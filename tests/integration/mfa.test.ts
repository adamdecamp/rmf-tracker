// Two-factor sign-in against the database: setting it up, signing in with a code or a recovery code, the replay guard,
// the shared lockout, turning it off, new recovery codes, and the administrator's policy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { hashPassword, type User } from "../../src/lib/auth.ts";
import { challengeByToken, createChallenge, verifyChallengeCode, mfaState, disableOwn, regenerateCodes, clearMfa } from "../../src/lib/mfa.ts";
import { base32Decode, hotp, newSecret, stepAt } from "../../src/lib/totp-core.ts";

const add = (username: string, admin = false): User => {
  const id = Number(run("INSERT INTO users(username, display_name, password_hash, is_admin) VALUES (?,?,?,?)", username, username, hashPassword("x".repeat(20)), admin ? 1 : 0).lastInsertRowid);
  return get<User>("SELECT id, username, display_name, email, is_admin, active, external_org FROM users WHERE id = ?", id)!;
};
const codeAt = (secret: string, step: number) => hotp(base32Decode(secret)!, step);
const now = () => stepAt(Date.now());

/** Sets two-factor up the way the Account page does; returns the secret and the recovery codes shown. */
async function setUp(u: User) {
  const secret = newSecret();
  const { token } = await createChallenge(u.id, "account", "password", secret);
  const r = await verifyChallengeCode((await challengeByToken(token))!, codeAt(secret, now()));
  assert.deepEqual(r, { ok: true, done: false });
  const shown = (await challengeByToken(token))!;
  assert.equal(shown.kind, "codes");
  assert.equal(shown.setupSecret, null, "the secret is not kept on the challenge once set up");
  return { secret, codes: shown.codes!, step: get<{ totp_last_step: number }>("SELECT totp_last_step FROM users WHERE id = ?", u.id)!.totp_last_step };
}

test("setting up: a wrong first code is refused and counted; the right one turns it on with ten recovery codes", async () => {
  const u = add("mfa.setup");
  const secret = newSecret();
  const { token } = await createChallenge(u.id, "account", "password", secret);
  const ch = (await challengeByToken(token))!;
  const bad = await verifyChallengeCode(ch, codeAt(secret, now() + 5));
  assert.equal(bad.ok, false);
  assert.equal(get<{ failed_logins: number }>("SELECT failed_logins FROM users WHERE id = ?", u.id)!.failed_logins, 1);
  assert.deepEqual(await verifyChallengeCode(ch, codeAt(secret, now())), { ok: true, done: false });
  const st = await mfaState(u);
  assert.equal(st.enabled, true);
  assert.equal(st.recoveryLeft, 10);
  assert.equal(get<{ totp_secret: string }>("SELECT totp_secret FROM users WHERE id = ?", u.id)!.totp_secret, secret);
});

test("signing in: the code used to set up can't be replayed; the next one works once", async () => {
  const u = add("mfa.signin");
  const { secret, step } = await setUp(u);
  const sign = async (code: string) => verifyChallengeCode((await challengeByToken((await createChallenge(u.id, "sign-in", "password", null)).token))!, code);
  const replay = await sign(codeAt(secret, step));
  assert.equal(replay.ok, false, "same step as the set-up");
  assert.match(!replay.ok ? replay.error : "", /used already\. Wait for your app to show the next one/, "says why, so someone who just set it up isn't told their phone is wrong");
  const wrong = await sign(codeAt(secret, now() + 7));
  assert.match(!wrong.ok ? wrong.error : "", /is not right/, "a code that was never right still reads as wrong");
  const r = await sign(codeAt(secret, now() + 1));
  assert.deepEqual(r, { ok: true, done: true, method: "totp" });
  assert.equal((await sign(codeAt(secret, now() + 1))).ok, false, "and that one only once");
});

test("a recovery code signs in once; a finished sign-in's challenge is gone", async () => {
  const u = add("mfa.recovery");
  const { codes } = await setUp(u);
  const { token } = await createChallenge(u.id, "sign-in", "password", null);
  assert.deepEqual(await verifyChallengeCode((await challengeByToken(token))!, codes[3].toUpperCase()), { ok: true, done: true, method: "recovery" });
  assert.equal(await challengeByToken(token), null);
  assert.equal((await mfaState(u)).recoveryLeft, 9);
  const again = await createChallenge(u.id, "sign-in", "password", null);
  assert.equal((await verifyChallengeCode((await challengeByToken(again.token))!, codes[3])).ok, false);
});

test("five wrong codes lock the account and end the half-done sign-in", async () => {
  const u = add("mfa.lock");
  const { secret } = await setUp(u);
  run("UPDATE users SET failed_logins = 0 WHERE id = ?", u.id);
  const { token } = await createChallenge(u.id, "sign-in", "password", null);
  for (let i = 0; i < 5; i++) assert.equal((await verifyChallengeCode((await challengeByToken(token))!, "000000")).ok, false);
  assert.ok(get<{ locked_until: string | null }>("SELECT locked_until FROM users WHERE id = ?", u.id)!.locked_until);
  assert.equal(await challengeByToken(token), null);
  // Even the right code is refused while locked.
  const t2 = await createChallenge(u.id, "sign-in", "password", null);
  const r = await verifyChallengeCode((await challengeByToken(t2.token))!, codeAt(secret, now() + 1));
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /locked/);
});

test("a disabled account's challenge no longer counts; an expired one neither", async () => {
  const u = add("mfa.disabled");
  const { token } = await createChallenge(u.id, "sign-in", "password", null);
  run("UPDATE users SET active = 0 WHERE id = ?", u.id);
  assert.equal(await challengeByToken(token), null);
  run("UPDATE users SET active = 1 WHERE id = ?", u.id);
  run("UPDATE mfa_challenges SET expires_at = '2000-01-01' WHERE user_id = ?", u.id);
  assert.equal(await challengeByToken(token), null);
});

test("turning it off needs a code, and is refused where the policy requires it", async () => {
  const u = add("mfa.off", true);
  const { secret } = await setUp(u);
  setSetting("mfa_policy", "admins");
  await assert.rejects(disableOwn(u, codeAt(secret, now() + 1)), /requires two-factor/);
  setSetting("mfa_policy", "optional");
  run("UPDATE users SET failed_logins = 0 WHERE id = ?", u.id);
  await assert.rejects(disableOwn(u, "111111"), /not right/);
  await disableOwn(u, codeAt(secret, now() + 1));
  assert.equal((await mfaState(u)).enabled, false);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM mfa_recovery_codes WHERE user_id = ?", u.id)!.n, 0);
});

test("new recovery codes replace the old ones; an administrator's reset clears everything", async () => {
  const u = add("mfa.regen");
  const { secret, codes } = await setUp(u);
  const fresh = await regenerateCodes(u, codeAt(secret, now() + 1));
  assert.equal(fresh.length, 10);
  const t = await createChallenge(u.id, "sign-in", "password", null);
  assert.equal((await verifyChallengeCode((await challengeByToken(t.token))!, codes[0])).ok, false, "an old code");
  const t2 = await createChallenge(u.id, "sign-in", "password", null);
  assert.equal((await verifyChallengeCode((await challengeByToken(t2.token))!, fresh[0])).ok, true, "a new code");
  await clearMfa(u.id);
  const st = await mfaState(u);
  assert.deepEqual([st.enabled, st.recoveryLeft], [false, 0]);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM mfa_challenges WHERE user_id = ?", u.id)!.n, 0);
});

test("the policy marks who must have it", async () => {
  const admin = add("mfa.pol.admin", true), staff = add("mfa.pol.staff");
  setSetting("mfa_policy", "admins");
  assert.deepEqual([(await mfaState(admin)).required, (await mfaState(staff)).required], [true, false]);
  setSetting("mfa_policy", "all");
  assert.equal((await mfaState(staff)).required, true);
  setSetting("mfa_policy", "optional");
});

test("a used code can't turn two-factor off or make new recovery codes either", async () => {
  const u = add("mfa.used");
  const { secret, step } = await setUp(u);
  await assert.rejects(disableOwn(u, codeAt(secret, step)), /used already/);
  await assert.rejects(regenerateCodes(u, codeAt(secret, step)), /used already/);
  assert.equal((await mfaState(u)).enabled, true);
});
