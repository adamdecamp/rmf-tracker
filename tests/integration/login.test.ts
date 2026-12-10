// Password sign-in: a wrong password gets the same answer whatever the account, so the sign-in page doesn't tell a
// guesser which usernames exist, which are disabled, or which are administrators (exempt from CAC/PIV or SSO only).
import { test } from "node:test";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { run, setSetting } from "../../src/lib/db.ts";
import { hashPassword, login } from "../../src/lib/auth.ts";

const PW = "correct horse battery staple 1";
const add = (username: string, o: { admin?: boolean; active?: boolean } = {}) =>
  run("INSERT INTO users(username, display_name, password_hash, is_admin, active) VALUES (?,?,?,?,?)", username, username, hashPassword(PW), o.admin ? 1 : 0, o.active === false ? 0 : 1);

test("a wrong password is answered the same for a missing, disabled or SSO-only account", () => {
  add("login.user"); add("login.gone", { active: false }); add("login.admin", { admin: true });
  setSetting("oidc_enabled", "1"); setSetting("oidc_required", "1");
  const generic = { error: "Invalid username or password." };
  for (const name of ["login.nobody", "login.gone", "login.user", "login.admin"]) assert.deepEqual(login(name, "wrong password here"), generic, name);
  // With the right password the reason is shown, and administrators can still use a password.
  assert.deepEqual(login("login.gone", PW), { error: "This account is disabled." });
  assert.match(login("login.user", PW).error ?? "", /requires single sign-on/);
  assert.equal(login("login.admin", PW).user?.username, "login.admin");
  setSetting("oidc_required", "0");
  assert.equal(login("login.user", PW).user?.username, "login.user");
});

test("five wrong passwords lock the account, even with the right one after", () => {
  add("login.locked");
  for (let i = 0; i < 5; i++) assert.equal(login("login.locked", "wrong password here").error, "Invalid username or password.");
  assert.match(login("login.locked", PW).error ?? "", /Account locked/);
});

test("an unknown username costs the same one scrypt as a wrong password", () => {
  add("timing.test");
  login("nobody.test", "x"); // the dummy hash is made once, on first use
  const real = crypto.scryptSync;
  let calls = 0;
  (crypto as { scryptSync: typeof real }).scryptSync = ((...a: Parameters<typeof real>) => { calls++; return real(...a); }) as typeof real;
  try {
    login("nobody-else.test", "wrong");
    const unknown = calls; calls = 0;
    login("timing.test", "wrong");
    assert.deepEqual([unknown, calls], [1, 1]);
  } finally { (crypto as { scryptSync: typeof real }).scryptSync = real; }
});
