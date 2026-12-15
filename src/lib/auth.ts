import "server-only";
import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { all, get, q, run, tx } from "./db";
import { hashEntry, GENESIS } from "./audit-chain-core";
import { clampPolicy, sessionState, shouldTouch, type Policy, type SessionState } from "./session-core";
import type { RoleId } from "./rmf";
import { bannerText, bannerId, loginNotice, type Notice } from "./login-notice-core";

const COOKIE = "rmf_session";
export const LOCK_AFTER = 5;
export const LOCK_MINUTES = 15;

/** external_org is set on an external C3PAO or DIBCAC assessor's account (the organization's name); null for staff. */
export type User = { id: number; username: string; display_name: string; email: string | null; is_admin: number; active: number; external_org?: string | null };
export const isExternal = (u: Pick<User, "external_org">) => !!u.external_org;

export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}
export function verifyPassword(pw: string, stored: string) {
  const [alg, s, k] = stored.split("$");
  if (alg !== "scrypt" || !s || !k) return false;
  const key = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(k, "base64");
  return want.length === key.length && crypto.timingSafeEqual(want, key);
}
export function passwordProblem(pw: string) {
  if (pw.length < 15) return "Passwords must be at least 15 characters (IA-5(1)).";
  if (pw.length > 256) return "Password is too long.";
  return null;
}

const tokenHash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

/** Session lock and termination policy (AC-11, AC-12), set by administrators. */
export function sessionPolicy(): Policy {
  const g = (k: string) => Number(get<{ value: string }>("SELECT value FROM settings WHERE key = ?", k)?.value);
  return clampPolicy(g("session_idle_minutes"), g("session_max_hours"));
}

/** The system use notification shown at sign-in (AC-8), chosen by administrators. */
export function loginBanner() {
  const g = (k: string) => get<{ value: string }>("SELECT value FROM settings WHERE key = ?", k)?.value;
  const text = bannerText(g("login_banner_mode"), g("login_banner_text"));
  return { text, id: bannerId(text), mode: g("login_banner_mode") ?? "generic" };
}

export type LoginMethod = "password" | "CAC/PIV" | "single sign-on" | "directory" | "password + authenticator code" | "directory + authenticator code";

/**
 * Start a session after a successful sign-in. Records the sign-in (time, address, method) and builds the previous logon
 * notice (AC-9) from what was recorded last time, shown once in this session. Returns the banner the user agreed to (AC-8),
 * for the caller's sign-in audit entry.
 */
export async function createSession(userId: number, method: LoginMethod = "password") {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + sessionPolicy().maxHours * 3600_000);
  const h = await headers();
  const ipRaw = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const ip = ipRaw ? ipRaw.slice(0, 64) : null;
  const prev = get<{ last_login_at: string | null; last_login_ip: string | null; last_login_method: string | null; failed_since_success: number; last_failed_at: string | null }>(
    "SELECT last_login_at, last_login_ip, last_login_method, failed_since_success, last_failed_at FROM users WHERE id = ?", userId);
  const notice = loginNotice({ prevAt: prev?.last_login_at ?? null, prevIp: prev?.last_login_ip ?? null, prevMethod: prev?.last_login_method ?? null, failed: prev?.failed_since_success ?? 0, lastFailedAt: prev?.last_failed_at ?? null });
  run("UPDATE users SET last_login_at = datetime('now'), last_login_ip = ?, last_login_method = ?, failed_since_success = 0, failed_logins = 0, locked_until = NULL WHERE id = ?", ip, method, userId);
  run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at, user_agent, ip, login_notice) VALUES (?,?,?,?,?,?,?)",
    tokenHash(token), userId, expires.toISOString(), new Date().toISOString(), (h.get("user-agent") ?? "").slice(0, 200) || null, ip, JSON.stringify(notice));
  // Purge ended sessions: past their limit, or idle longer than the lock time (they can no longer be used anyway).
  run("DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?", new Date().toISOString(), new Date(Date.now() - sessionPolicy().idleMinutes * 60_000).toISOString());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.RMF_SECURE_COOKIES === "1", path: "/", expires });
  return { banner: loginBanner().id, notice };
}

/** The previous logon notice for this session, until the user dismisses it. */
export async function sessionNotice(): Promise<Notice | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const v = get<{ login_notice: string | null }>("SELECT login_notice FROM sessions WHERE token_hash = ?", tokenHash(t))?.login_notice;
  let n: Notice | null = null;
  try { n = v ? (JSON.parse(v) as Notice) : null; } catch { /* unreadable: show nothing */ }
  // An ordinary notice is shown once, on the first page after sign-in (AC-9 asks that it be shown, not that it be
  // dismissed). One that reports failed sign-in attempts stays until the user dismisses it.
  if (v && !n?.warn) await q.run("UPDATE sessions SET login_notice = NULL WHERE token_hash = ?", tokenHash(t));
  return n;
}
export async function dismissSessionNotice() {
  const t = (await cookies()).get(COOKIE)?.value;
  if (t) run("UPDATE sessions SET login_notice = NULL WHERE token_hash = ?", tokenHash(t));
}

export async function destroySession() {
  const c = await cookies();
  const t = c.get(COOKIE)?.value;
  if (t) run("DELETE FROM sessions WHERE token_hash = ?", tokenHash(t));
  c.delete(COOKIE);
}

/** End the user's sessions on other browsers and devices, keeping this one (after a password change: IA-5, AC-12). Returns how many ended. */
export async function endOtherSessions(userId: number) {
  return endSessionsExcept(userId, (await cookies()).get(COOKIE)?.value);
}
/** End every session of the user but the one with this cookie token (all of them with none). */
export const endSessionsExcept = (userId: number, token: string | undefined) =>
  Number(run("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userId, token ? tokenHash(token) : "").changes);

type SessionRow = User & { token_hash: string; created_at: string; last_seen_at: string | null; expires_at: string };

/**
 * The signed-in user's session and its state. An idle or expired session is deleted here (AC-11, AC-12) and audited once.
 * `touch` records activity (throttled); status checks and router prefetches do not count as activity.
 */
export async function sessionStatus(touch: boolean): Promise<{ user: User | null; state: SessionState | null; policy: Policy }> {
  const policy = sessionPolicy();
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return { user: null, state: null, policy };
  const s = get<SessionRow>(
    `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.active, u.external_org, s.token_hash, s.created_at, s.last_seen_at, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    tokenHash(t),
  );
  if (!s || !s.active) return { user: null, state: null, policy };
  const now = Date.now();
  const state = sessionState(s, now, policy);
  const user: User = { id: s.id, username: s.username, display_name: s.display_name, email: s.email, is_admin: s.is_admin, active: s.active, external_org: s.external_org ?? null };
  if (!state.ok) {
    if (Number(run("DELETE FROM sessions WHERE token_hash = ?", s.token_hash).changes))
      audit(user, state.reason === "idle" ? "Session locked after inactivity" : "Session ended at time limit", { details: { idle_minutes: policy.idleMinutes, max_hours: policy.maxHours, last_activity: s.last_seen_at } });
    return { user: null, state, policy };
  }
  if (touch && shouldTouch(s.last_seen_at, now)) {
    run("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?", new Date(now).toISOString(), s.token_hash);
    return { user, state: sessionState({ ...s, last_seen_at: new Date(now).toISOString() }, now, policy), policy };
  }
  return { user, state, policy };
}

/** Whether this request is a router prefetch rather than the user opening the page. */
export async function isPrefetch() {
  const h = await headers();
  return h.get("next-router-prefetch") === "1" || h.get("purpose") === "prefetch" || !!h.get("sec-purpose")?.includes("prefetch");
}

/** Whoever is signed in, staff or an external assessor. Only pages and actions that serve both use this. */
export async function signedInUser(): Promise<User | null> {
  // A page or action request is user activity; a router prefetch is not.
  return (await sessionStatus(!(await isPrefetch()))).user;
}

/**
 * The signed-in member of the organization's staff. An external assessor's account counts as not signed in here, so
 * every staff page, action, export and API route refuses it without a check of its own; it has the assessor pages.
 */
export async function currentUser(): Promise<User | null> {
  const u = await signedInUser();
  return u && !isExternal(u) ? u : null;
}

export async function requireUser(): Promise<User> {
  if (!get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/setup");
  const u = await signedInUser();
  if (!u) redirect("/login");
  if (isExternal(u)) redirect("/c3pao");
  return u;
}

/** For the assessor pages: an external assessor's account; staff go back to the app. */
export async function requireAssessor(): Promise<User> {
  const u = await signedInUser();
  if (!u) redirect("/login");
  if (!isExternal(u)) redirect("/");
  return u;
}

/** For pages and actions every account uses (password, rules of behavior, signing out). */
export async function requireSignedIn(): Promise<User> {
  const u = await signedInUser();
  if (!u) redirect("/login");
  return u;
}
/** For server actions: throws a readable error the action handler shows to the user. */
export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (!u.is_admin) throw new Error("Administrator privileges are required.");
  return u;
}
/** For pages: non-administrators get a 404 rather than learning the page exists. */
export async function requireAdminPage(): Promise<User> {
  const u = await requireUser();
  if (!u.is_admin) notFound();
  return u;
}

// An unknown username still costs one scrypt, as a wrong password does. Hashing a fresh dummy each time cost two (hash,
// then verify), so an unknown name took twice as long to refuse, which told the timing apart.
let dummy: string | null = null;
const dummyHash = () => (dummy ??= hashPassword("timing-equalizer"));

export function login(username: string, password: string): { user?: User; error?: string } {
  const u = get<User & { password_hash: string; failed_logins: number; locked_until: string | null }>("SELECT * FROM users WHERE username = ?", username);
  const generic = "Invalid username or password.";
  if (!u) { verifyPassword(password, dummyHash()); return { error: generic }; }
  // Failed attempts are counted for the next sign-in's notice (AC-9), including attempts while locked.
  const failed = () => run("UPDATE users SET failed_since_success = failed_since_success + 1, last_failed_at = ? WHERE id = ?", new Date().toISOString(), u.id);
  if (u.locked_until && u.locked_until > new Date().toISOString()) { failed(); return { error: `Account locked after ${LOCK_AFTER} failed attempts. Try again later or ask an administrator.` }; }
  if (!verifyPassword(password, u.password_hash)) {
    const n = u.failed_logins + 1;
    run("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", n >= LOCK_AFTER ? 0 : n, n >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null, u.id);
    failed();
    return { error: generic };
  }
  // Only someone who knows the password learns why the account can't sign in this way: answered earlier, these told
  // anyone which usernames exist, which are disabled and which are administrators.
  if (!u.active) return { error: "This account is disabled." };
  // An external assessor's account is the organization's own password account: its CAC/PIV binding and identity provider
  // cover the organization's people, not the C3PAO's.
  if (!u.is_admin && !u.external_org && get<{ value: string }>("SELECT value FROM settings WHERE key = 'cert_login'")?.value === "on" && get<{ value: string }>("SELECT value FROM settings WHERE key = 'cert_required'")?.value === "1")
    return { error: "This system requires CAC/PIV sign-in. Insert your card and choose “Sign in with CAC/PIV”." };
  if (!u.is_admin && !u.external_org && get<{ value: string }>("SELECT value FROM settings WHERE key = 'oidc_enabled'")?.value === "1" && get<{ value: string }>("SELECT value FROM settings WHERE key = 'oidc_required'")?.value === "1")
    return { error: "This system requires single sign-on. Use the sign-on button above." };
  return { user: u };
}

/**
 * Check a signed-in user's current password before they change it. Wrong guesses count toward the same lockout as
 * sign-in (AC-7), so someone holding an unattended session can't try passwords without limit to take the account:
 * at the limit the account locks and its sessions end. Returns the problem, or null when the password is right.
 */
export function confirmCurrentPassword(userId: number, password: string): string | null {
  const u = get<{ password_hash: string; failed_logins: number; locked_until: string | null }>("SELECT password_hash, failed_logins, locked_until FROM users WHERE id = ?", userId);
  if (!u) return "Account not found.";
  const now = new Date().toISOString();
  if (u.locked_until && u.locked_until > now) return `Account locked after ${LOCK_AFTER} failed attempts. Try again later or ask an administrator.`;
  if (verifyPassword(password, u.password_hash)) {
    if (u.failed_logins) run("UPDATE users SET failed_logins = 0 WHERE id = ?", userId);
    return null;
  }
  const n = u.failed_logins + 1, lock = n >= LOCK_AFTER;
  run("UPDATE users SET failed_logins = ?, locked_until = ?, failed_since_success = failed_since_success + 1, last_failed_at = ? WHERE id = ?",
    lock ? 0 : n, lock ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null, now, userId);
  if (!lock) return "Current password is incorrect.";
  run("DELETE FROM sessions WHERE user_id = ?", userId);
  return `Current password is incorrect. After ${LOCK_AFTER} failed attempts the account is locked for ${LOCK_MINUTES} minutes and signed out.`;
}

/** Find the account bound to a CAC/PIV identity: EDIPI first, then UPN. */
export function userForCert(id: { edipi: string | null; upn: string | null }) {
  type Row = User & { failed_logins: number; locked_until: string | null };
  if (id.edipi) { const u = get<Row>("SELECT * FROM users WHERE cert_edipi = ?", id.edipi); if (u) return u; }
  if (id.upn) { const u = get<Row>("SELECT * FROM users WHERE cert_upn = ? COLLATE NOCASE", id.upn); if (u) return u; }
  return undefined;
}

/* ---------- Per-system role authorization ---------- */

export function systemRoles(userId: number, systemId: number): RoleId[] {
  return all<{ role: RoleId }>("SELECT DISTINCT role FROM effective_roles WHERE user_id = ? AND system_id = ?", userId, systemId).map((r) => r.role);
}
export function canView(u: User, systemId: number) {
  if (isExternal(u)) return false;
  return !!u.is_admin || systemRoles(u.id, systemId).length > 0;
}
export function hasRole(u: User, systemId: number, roles: RoleId[]) {
  if (isExternal(u)) return false;
  if (u.is_admin) return true;
  const mine = systemRoles(u.id, systemId);
  return roles.some((r) => mine.includes(r));
}
export function assertRole(u: User, systemId: number, roles: RoleId[], what = "perform this action") {
  if (!hasRole(u, systemId, roles)) throw new Error(`You need one of these roles on this system to ${what}: ${roles.join(", ")}.`);
}

export function visibleSystemIds(u: User): number[] | "all" {
  if (isExternal(u)) return [];
  if (u.is_admin) return "all";
  return all<{ system_id: number }>("SELECT DISTINCT system_id FROM effective_roles WHERE user_id = ?", u.id).map((r) => r.system_id);
}

export function audit(u: User | null, action: string, opts: { system?: number | null | undefined; entity?: string | undefined; id?: string | number | undefined; details?: unknown } = {}) {
  // Hash-chained (AU-9): the entry's hash covers its fields and the previous entry's hash. One transaction, so the link is exact.
  tx(() => {
    const prev = get<{ hash: string | null }>("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1")?.hash ?? GENESIS;
    const row = {
      at: new Date().toISOString().slice(0, 19).replace("T", " "), user_id: u?.id ?? null, username: u?.username ?? "system", system_id: opts.system ?? null, action,
      entity: opts.entity ?? null, entity_id: opts.id == null ? null : String(opts.id), details: opts.details == null ? null : JSON.stringify(opts.details),
    };
    const id = Number(run("INSERT INTO audit_log(at, user_id, username, system_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?,?,?)",
      row.at, row.user_id, row.username, row.system_id, row.action, row.entity, row.entity_id, row.details).lastInsertRowid);
    run("UPDATE audit_log SET prev_hash = ?, hash = ? WHERE id = ?", prev, hashEntry(prev, { id, ...row }), id);
  });
  (globalThis as { __rmfAuditNudge?: () => void }).__rmfAuditNudge?.(); // audit forwarding, when configured
}
