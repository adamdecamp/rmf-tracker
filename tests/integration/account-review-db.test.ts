// Inactive-account disabling (AC-2(3)) and the account review (AC-2 j) against the database: who is disabled, that their
// sessions end, and that the last administrator is never locked out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user, count } from "./fixtures.ts";

const NOW = new Date("2026-12-10T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
const active = (id: number) => get<{ active: number }>("SELECT active FROM users WHERE id = ?", id)!.active;
const session = (id: number) => run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?,?)", `t-${id}-${Math.random()}`, id, "2099-01-01T00:00:00Z", NOW.toISOString());

test("inactive accounts are disabled and signed out; exempt and recent ones are not", async () => {
  const { runInactivity } = await import("../../src/lib/account-review.ts");
  run("UPDATE users SET created_at = ?, last_login_at = ?", ago(400), ago(1)); // everyone already here is recent
  const stale = user(), exempt = user(), fresh = user(), reenabled = user();
  run("UPDATE users SET created_at = ?, last_login_at = ? WHERE id IN (?,?,?,?)", ago(400), ago(120), stale.id, exempt.id, fresh.id, reenabled.id);
  run("UPDATE users SET last_login_at = ? WHERE id = ?", ago(10), fresh.id);
  run("UPDATE users SET inactivity_exempt = 1 WHERE id = ?", exempt.id);
  run("UPDATE users SET reenabled_at = ? WHERE id = ?", ago(5), reenabled.id);
  session(stale.id);

  setSetting("inactive_days", "");
  assert.deepEqual(runInactivity("Manual", null, NOW), [], "off until a period is set");

  setSetting("inactive_days", "90");
  const off = runInactivity("Manual", null, NOW);
  assert.deepEqual(off.map((a) => a.id), [stale.id]);
  assert.equal(active(stale.id), 0);
  assert.equal(count("SELECT 1 FROM sessions WHERE user_id = ?", stale.id), 0, "its sessions end");
  assert.match(get<{ disabled_reason: string }>("SELECT disabled_reason FROM users WHERE id = ?", stale.id)!.disabled_reason, /No activity for 90\+ days/);
  for (const u of [exempt, fresh, reenabled]) assert.equal(active(u.id), 1);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Disabled inactive account (manual)' AND entity_id = ?", stale.username), 1);
  assert.deepEqual(runInactivity("Manual", null, NOW), [], "running again finds nothing new");
});

test("when every administrator is inactive, the most recently active one is kept", async () => {
  const { runInactivity } = await import("../../src/lib/account-review.ts");
  run("UPDATE users SET is_admin = 0");
  const older = user({ admin: true }), newer = user({ admin: true });
  run("UPDATE users SET created_at = ?, last_login_at = ? WHERE id = ?", ago(400), ago(300), older.id);
  run("UPDATE users SET created_at = ?, last_login_at = ? WHERE id = ?", ago(400), ago(200), newer.id);
  setSetting("inactive_days", "90");
  const off = runInactivity("Scheduled", null, NOW).map((a) => a.id);
  assert.ok(off.includes(older.id));
  assert.ok(!off.includes(newer.id));
  assert.equal(active(newer.id), 1, "someone can still sign in to administer");
});

test("an account review records every decision and disables only those marked", async () => {
  const { submitReview, reviewById, reviewLines, reviewStatus } = await import("../../src/lib/account-review.ts");
  run("UPDATE users SET active = 0");
  const admin = user({ admin: true }), keep = user(), drop = user();
  session(drop.id);
  const d = (decision: string, note = "") => ({ decision, note });
  assert.throws(() => submitReview(admin, new Map([[admin.id, d("keep")], [keep.id, d("keep")]]), ""), /Choose Keep or Disable/);
  assert.throws(() => submitReview(admin, new Map([[admin.id, d("keep")], [keep.id, d("keep")], [drop.id, d("disable")]]), ""), /Give a reason/);
  assert.throws(() => submitReview(admin, new Map([[admin.id, d("disable", "x")], [keep.id, d("keep")], [drop.id, d("keep")]]), ""), /your own account/);
  assert.equal(active(drop.id), 1, "a refused review changes nothing");

  const r = submitReview(admin, new Map([[admin.id, d("keep")], [keep.id, d("keep")], [drop.id, d("disable", "Left the program")]]), "Quarterly");
  assert.deepEqual([r.accounts, r.disabled], [3, 1]);
  assert.equal(active(drop.id), 0);
  assert.equal(active(keep.id), 1);
  assert.equal(count("SELECT 1 FROM sessions WHERE user_id = ?", drop.id), 0);
  const row = reviewById(r.id)!;
  assert.deepEqual([row.kept, row.disabled, row.notes, row.reviewer], [2, 1, "Quarterly", admin.username]);
  assert.deepEqual(reviewLines(row).map((l) => [l.username, l.decision, l.note]), [[admin.username, "keep", ""], [keep.username, "keep", ""], [drop.username, "disable", "Left the program"]], "in name order");
  assert.equal(reviewStatus().never, false);
});
