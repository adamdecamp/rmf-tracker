// Changing your password ends your sessions on other browsers: whoever knew the old password may be signed in there.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { get, run } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

test("a password change keeps this session and ends the user's others", async () => {
  const { endSessionsExcept } = await import("../../src/lib/auth.ts");
  const me = user(), other = user();
  const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
  const open = (uid: number, t: string) => run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?,?)", hash(t), uid, "2999-01-01T00:00:00Z", new Date().toISOString());
  open(me.id, "mine-here"); open(me.id, "mine-laptop"); open(me.id, "mine-phone"); open(other.id, "theirs");
  assert.equal(endSessionsExcept(me.id, "mine-here"), 2);
  const left = (uid: number) => get<{ n: number }>("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", uid)!.n;
  assert.equal(left(me.id), 1);
  assert.ok(get("SELECT 1 AS x FROM sessions WHERE token_hash = ?", hash("mine-here")));
  assert.equal(left(other.id), 1, "other users' sessions are untouched");
  assert.equal(endSessionsExcept(me.id, undefined), 1);
});
