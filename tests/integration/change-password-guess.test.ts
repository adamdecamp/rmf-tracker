// The change-password form asks for the current password so that someone at an unattended session can't take the
// account. Wrong guesses there count toward the sign-in lockout, so it can't be guessed without limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { get, run } from "../../src/lib/db.ts";
import { confirmCurrentPassword, hashPassword } from "../../src/lib/auth.ts";

const PW = "correct horse battery staple 1";

test("wrong current passwords lock the account and end its sessions", () => {
  const id = Number(run("INSERT INTO users(username, display_name, password_hash) VALUES ('pwguess.user', 'U', ?)", hashPassword(PW)).lastInsertRowid);
  run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?,?)", crypto.randomBytes(16).toString("hex"), id, "2999-01-01T00:00:00Z", new Date().toISOString());
  assert.equal(confirmCurrentPassword(id, PW), null);
  for (let i = 0; i < 4; i++) assert.equal(confirmCurrentPassword(id, `guess ${i}`), "Current password is incorrect.");
  assert.ok(get("SELECT 1 AS x FROM sessions WHERE user_id = ?", id), "still signed in before the limit");
  assert.match(confirmCurrentPassword(id, "guess 5") ?? "", /locked for 15 minutes/);
  assert.equal(get("SELECT 1 AS x FROM sessions WHERE user_id = ?", id), undefined, "signed out at the limit");
  assert.match(confirmCurrentPassword(id, PW) ?? "", /Account locked/, "even the right password waits out the lock");
  assert.equal(get<{ n: number }>("SELECT failed_since_success AS n FROM users WHERE id = ?", id)!.n, 5, "the next sign-in's notice counts them");
});

test("a right password clears earlier wrong guesses", () => {
  const id = Number(run("INSERT INTO users(username, display_name, password_hash) VALUES ('pwguess.two', 'U', ?)", hashPassword(PW)).lastInsertRowid);
  for (let i = 0; i < 4; i++) confirmCurrentPassword(id, `guess ${i}`);
  assert.equal(confirmCurrentPassword(id, PW), null);
  assert.equal(confirmCurrentPassword(id, "one more"), "Current password is incorrect.");
});
