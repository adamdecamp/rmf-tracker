import "server-only";
// Two-factor sign-in with an authenticator app (IA-2(1), IA-2(2), IA-2(8)). A password (or directory password) that is
// right does not make a session for an account with two-factor on: it makes a short-lived challenge, kept in the
// database and named by a cookie, that a code from the app (or a recovery code) completes. When an administrator
// requires two-factor for the account and it has none yet, the challenge sets it up first. CAC/PIV and single sign-on
// are multi-factor already (the card and PIN, or the identity provider), so they never see this.
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { q, getSetting } from "./db";
import { LOCK_AFTER, LOCK_MINUTES, audit, type User } from "./auth";
import {
  mfaPolicyOf, mfaRequiredFor, newRecoveryCodes, newSecret, recoveryHash, verifyTotp, isRecoveryShape, normalizeCode, type MfaPolicy,
} from "./totp-core";

const COOKIE = "rmf_mfa";
/** How long a half-done sign-in waits for its code. Long enough to install an app and scan the code. */
const CHALLENGE_MINUTES = 10;
const tokenHash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export const mfaPolicy = (): MfaPolicy => mfaPolicyOf(getSetting("mfa_policy"));
export const issuer = () => (getSetting("org_name") || "RAMP").slice(0, 60);

export type MfaState = { enabled: boolean; enabledAt: string | null; recoveryLeft: number; required: boolean };
export async function mfaState(u: Pick<User, "id" | "is_admin" | "external_org">): Promise<MfaState> {
  const r = await q.get<{ totp_enabled_at: string | null; left: number }>(
    "SELECT totp_enabled_at, (SELECT COUNT(*) FROM mfa_recovery_codes c WHERE c.user_id = users.id AND c.used_at IS NULL) AS left FROM users WHERE id = ?", u.id);
  return { enabled: !!r?.totp_enabled_at, enabledAt: r?.totp_enabled_at ?? null, recoveryLeft: r?.left ?? 0, required: mfaRequiredFor(mfaPolicy(), u) };
}

/** "sign-in" waits for a code after a password; "setup" sets two-factor up during sign-in; "account" sets it up from the Account page; "codes" shows new recovery codes once. */
export type ChallengeKind = "sign-in" | "setup" | "account" | "codes";
/** `via`: "password" or "directory" for a sign-in; for "codes", "password-signin", "directory-signin" or "account". */
export type Challenge = { token: string; kind: ChallengeKind; via: string; user: User; setupSecret: string | null; codes: string[] | null };

/** A challenge row; returns its token (the cookie's value). Any older challenge of the account ends. */
export async function createChallenge(userId: number, kind: ChallengeKind, via: string, setupSecret: string | null, codes: string[] | null = null) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + CHALLENGE_MINUTES * 60_000);
  await q.run("DELETE FROM mfa_challenges WHERE expires_at < ? OR user_id = ?", new Date().toISOString(), userId);
  await q.run("INSERT INTO mfa_challenges(token_hash, user_id, via, setup_secret, codes, expires_at) VALUES (?,?,?,?,?,?)",
    tokenHash(token), userId, `${kind}:${via}`, setupSecret, codes ? JSON.stringify(codes) : null, expires.toISOString());
  return { token, expires };
}
async function newChallenge(userId: number, kind: ChallengeKind, via: string, setupSecret: string | null, codes: string[] | null = null) {
  const { token, expires } = await createChallenge(userId, kind, via, setupSecret, codes);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: process.env.RMF_SECURE_COOKIES === "1", path: "/", expires });
}

/** The challenge with this token, if it has not expired and its account is still active. */
export async function challengeByToken(t: string): Promise<Challenge | null> {
  const r = await q.get<User & { via: string; setup_secret: string | null; codes: string | null }>(
    `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.active, u.external_org, c.via, c.setup_secret, c.codes
     FROM mfa_challenges c JOIN users u ON u.id = c.user_id WHERE c.token_hash = ? AND c.expires_at > ?`, tokenHash(t), new Date().toISOString());
  if (!r || !r.active) return null;
  const [kind, via] = r.via.split(":") as [ChallengeKind, string];
  const { via: _v, setup_secret, codes, ...user } = r;
  return { token: t, kind, via, user, setupSecret: setup_secret, codes: codes ? (JSON.parse(codes) as string[]) : null };
}

/** The challenge this browser holds. */
export async function currentChallenge(): Promise<Challenge | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  return t ? challengeByToken(t) : null;
}

export async function endChallenge() {
  const c = await cookies();
  const t = c.get(COOKIE)?.value;
  if (t) await q.run("DELETE FROM mfa_challenges WHERE token_hash = ?", tokenHash(t));
  c.delete(COOKIE);
}

/**
 * After a right password: whether the sign-in needs a second step. Returns true (and sets the challenge cookie) when it
 * does, false when the account has two-factor off and nothing requires it.
 */
export async function beginSecondStep(u: User, via: "password" | "directory"): Promise<boolean> {
  const st = await mfaState(u);
  if (st.enabled) { await newChallenge(u.id, "sign-in", via, null); return true; }
  if (st.required) { await newChallenge(u.id, "setup", via, newSecret()); return true; }
  return false;
}

/** Start setting two-factor up from the Account page (the caller has checked the current password). */
export async function beginAccountSetup(u: User) {
  if ((await mfaState(u)).enabled) throw new Error("Two-factor sign-in is already on. Turn it off first to move it to a new phone.");
  await newChallenge(u.id, "account", "password", newSecret());
}

/**
 * A wrong code counts toward the same lockout as a wrong password (AC-7): five of either, and the account locks for
 * 15 minutes and this half-done sign-in ends. Returns the message to show.
 */
async function wrongCode(userId: number, code = "", used = false): Promise<string> {
  const u = await q.get<{ failed_logins: number }>("SELECT failed_logins FROM users WHERE id = ?", userId);
  const n = (u?.failed_logins ?? 0) + 1, lock = n >= LOCK_AFTER;
  await q.run("UPDATE users SET failed_logins = ?, locked_until = ?, failed_since_success = failed_since_success + 1, last_failed_at = ? WHERE id = ?",
    lock ? 0 : n, lock ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null, new Date().toISOString(), userId);
  if (lock) { await q.run("DELETE FROM mfa_challenges WHERE user_id = ?", userId); return `That code is not right. After ${LOCK_AFTER} failed attempts the account is locked for ${LOCK_MINUTES} minutes.`; }
  if (used) return "That code has been used already. Wait for your app to show the next one (codes change every 30 seconds), then type it.";
  return isRecoveryShape(code) ? "That recovery code is not right, or it has been used already." : "That code is not right. Check the time on your phone and try the newest code.";
}

const locked = async (userId: number) =>
  !!(await q.get("SELECT 1 AS x FROM users WHERE id = ? AND locked_until > ?", userId, new Date().toISOString()));

/**
 * Check a code from the app, or a recovery code, for an account with two-factor on. Records the step used so the code
 * can't be replayed, or marks the recovery code used. Returns "totp", "recovery" or null.
 */
async function checkCode(userId: number, code: string): Promise<"totp" | "recovery" | "used" | null> {
  const u = await q.get<{ totp_secret: string | null; totp_last_step: number | null }>("SELECT totp_secret, totp_last_step FROM users WHERE id = ?", userId);
  if (!u?.totp_secret) return null;
  if (normalizeCode(code).length) {
    const now = Date.now();
    const step = verifyTotp(u.totp_secret, code, now, u.totp_last_step);
    // A right code from a step already used (often the one that just turned two-factor on) is refused but named as such.
    if (step === null) return verifyTotp(u.totp_secret, code, now) !== null ? "used" : null;
    // Conditional, so two requests racing with the same code can't both pass.
    const r = await q.run("UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)", step, userId, step);
    return Number(r.changes) ? "totp" : "used";
  }
  if (!isRecoveryShape(code)) return null;
  const r = await q.run("UPDATE mfa_recovery_codes SET used_at = datetime('now') WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", userId, recoveryHash(code));
  return Number(r.changes) ? "recovery" : null;
}

/** For a change to one's own two-factor set-up: throws unless the code is right and unused (a used one counts as wrong). */
async function requireCode(u: User, code: string) {
  const m = await checkCode(u.id, code);
  if (!m || m === "used") { audit(u, "Two-factor code refused"); throw new Error(await wrongCode(u.id, code, m === "used")); }
}

async function enable(userId: number, secret: string, step: number): Promise<string[]> {
  const codes = newRecoveryCodes();
  await q.tx(async () => {
    await q.run("UPDATE users SET totp_secret = ?, totp_enabled_at = datetime('now'), totp_last_step = ? WHERE id = ?", secret, step, userId);
    await q.run("DELETE FROM mfa_recovery_codes WHERE user_id = ?", userId);
    for (const c of codes) await q.run("INSERT INTO mfa_recovery_codes(user_id, code_hash) VALUES (?,?)", userId, recoveryHash(c));
  });
  return codes;
}

export type VerifyResult = { ok: true; done: boolean; method?: "totp" | "recovery" } | { ok: false; error: string };

/**
 * The code typed on the sign-in or set-up page. For a sign-in, `done` means the caller makes the session now. For a
 * set-up, two-factor is turned on, the challenge turns into a "codes" one showing the recovery codes once, and `done`
 * is false until the user has seen them.
 */
export async function verifyChallengeCode(ch: Challenge, code: string): Promise<VerifyResult> {
  if (await locked(ch.user.id)) { await q.run("DELETE FROM mfa_challenges WHERE user_id = ?", ch.user.id); return { ok: false, error: `Account locked after ${LOCK_AFTER} failed attempts. Try again later or ask an administrator.` }; }
  if (ch.kind === "sign-in") {
    const m = await checkCode(ch.user.id, code);
    if (!m || m === "used") { audit(ch.user, "Two-factor code refused", m ? { details: { reason: "already used" } } : {}); return { ok: false, error: await wrongCode(ch.user.id, code, m === "used") }; }
    if (m === "recovery") {
      const left = (await mfaState(ch.user)).recoveryLeft;
      audit(ch.user, "Signed in with a recovery code", { details: { recovery_codes_left: left } });
    }
    await q.run("DELETE FROM mfa_challenges WHERE token_hash = ?", tokenHash(ch.token));
    return { ok: true, done: true, method: m };
  }
  if ((ch.kind === "setup" || ch.kind === "account") && ch.setupSecret) {
    const step = verifyTotp(ch.setupSecret, code, Date.now());
    if (step === null) { audit(ch.user, "Two-factor set-up code refused"); return { ok: false, error: await wrongCode(ch.user.id) }; }
    const codes = await enable(ch.user.id, ch.setupSecret, step);
    audit(ch.user, "Turned on two-factor sign-in", { details: { during: ch.kind === "setup" ? "sign-in (required)" : "account page" } });
    // The same challenge (and cookie) now shows the recovery codes once.
    await q.run("UPDATE mfa_challenges SET via = ?, setup_secret = NULL, codes = ? WHERE token_hash = ?",
      `codes:${ch.kind === "setup" ? `${ch.via}-signin` : "account"}`, JSON.stringify(codes), tokenHash(ch.token));
    return { ok: true, done: false };
  }
  return { ok: false, error: "This step has ended. Sign in again." };
}

/** Turn two-factor off for one's own account, with a current code or a recovery code. Refused where it is required. */
export async function disableOwn(u: User, code: string) {
  const st = await mfaState(u);
  if (!st.enabled) throw new Error("Two-factor sign-in is not on.");
  if (st.required) throw new Error("Your administrator requires two-factor sign-in for your account, so it can't be turned off. To move it to a new phone, ask an administrator to reset it.");
  if (await locked(u.id)) throw new Error(`Account locked after ${LOCK_AFTER} failed attempts. Try again later.`);
  await requireCode(u, code);
  await clearMfa(u.id);
  audit(u, "Turned off two-factor sign-in");
}

/** New recovery codes for one's own account, after a current code; the old ones stop working. Returns them. */
export async function regenerateCodes(u: User, code: string): Promise<string[]> {
  if (!(await mfaState(u)).enabled) throw new Error("Two-factor sign-in is not on.");
  if (await locked(u.id)) throw new Error(`Account locked after ${LOCK_AFTER} failed attempts. Try again later.`);
  await requireCode(u, code);
  const codes = newRecoveryCodes();
  await q.tx(async () => {
    await q.run("DELETE FROM mfa_recovery_codes WHERE user_id = ?", u.id);
    for (const c of codes) await q.run("INSERT INTO mfa_recovery_codes(user_id, code_hash) VALUES (?,?)", u.id, recoveryHash(c));
  });
  audit(u, "Made new two-factor recovery codes");
  return codes;
}

/** Show these recovery codes once on the Account's two-factor page. */
export async function showCodesOnce(u: User, codes: string[]) {
  await newChallenge(u.id, "codes", "account", null, codes);
}

/** Remove the account's authenticator and recovery codes (its owner turning it off, or an administrator's reset). */
export async function clearMfa(userId: number) {
  await q.tx(async () => {
    await q.run("UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?", userId);
    await q.run("DELETE FROM mfa_recovery_codes WHERE user_id = ?", userId);
    await q.run("DELETE FROM mfa_challenges WHERE user_id = ?", userId);
  });
}
