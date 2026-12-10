// Account management (AC-2): the inactivity check disables stale accounts and ends their sessions, and an account
// review records every decision and disables the accounts marked for it, both against the real database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { accounts, accountSettings, listReviews, reviewById, reviewLines, reviewStatus, runInactivity, submitReview } from "../../src/lib/account-review.ts";
import { count, user } from "./fixtures.ts";

const NOW = new Date("2026-06-01T12:00:00Z");
const stale = (id: number) => run("UPDATE users SET created_at = '2025-01-01 00:00:00', last_login_at = NULL, reenabled_at = NULL WHERE id = ?", id);
const session = (id: number) => run("INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?,?, '2099-01-01 00:00:00')", `t-${id}-${Math.random()}`, id);
const active = (id: number) => get<{ active: number; disabled_reason: string | null }>("SELECT active, disabled_reason FROM users WHERE id = ?", id)!;
// Start each test from a clean slate: only the accounts it makes are active.
const reset = () => { run("UPDATE users SET active = 0"); run("DELETE FROM account_reviews"); };

test("the inactivity check does nothing until a period is set", () => {
  reset();
  const a = user({ name: "idle" });
  stale(a.id);
  setSetting("inactive_days", "");
  assert.equal(accountSettings().inactiveDays, null);
  assert.deepEqual(runInactivity("Manual", null, NOW), []);
  assert.equal(active(a.id).active, 1);
  setSetting("inactive_days", "5000");
  assert.equal(accountSettings().inactiveDays, null, "a period past the maximum is ignored");
});

test("the inactivity check disables stale accounts, ends their sessions and audits each one", () => {
  reset();
  setSetting("inactive_days", "90");
  const admin = user({ admin: true, name: "boss" }), idle = user({ name: "idle" }), recent = user({ name: "busy" }), exempt = user({ name: "breakglass" });
  stale(idle.id); stale(exempt.id);
  run("UPDATE users SET last_login_at = '2026-05-20 08:00:00' WHERE id IN (?, ?)", recent.id, admin.id);
  run("UPDATE users SET inactivity_exempt = 1 WHERE id = ?", exempt.id);
  session(idle.id); session(recent.id);

  const off = runInactivity("Manual", admin, NOW);
  assert.deepEqual(off.map((a) => a.id), [idle.id]);
  assert.equal(active(idle.id).active, 0);
  assert.equal(active(idle.id).disabled_reason, "No activity for 90+ days");
  assert.equal(count("SELECT 1 FROM sessions WHERE user_id = ?", idle.id), 0, "the stale account's sessions end");
  assert.equal(count("SELECT 1 FROM sessions WHERE user_id = ?", recent.id), 1, "other sessions stay");
  assert.equal(active(recent.id).active, 1);
  assert.equal(active(exempt.id).active, 1, "an exempt account is never disabled");
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Disabled inactive account (manual)' AND entity_id = ?", idle.username), 1);

  // Re-enabling gives a fresh period.
  run("UPDATE users SET active = 1, reenabled_at = '2026-05-30 00:00:00' WHERE id = ?", idle.id);
  assert.deepEqual(runInactivity("Manual", admin, NOW), []);
});

test("the inactivity check keeps the most recently active administrator when every administrator is stale", () => {
  reset();
  setSetting("inactive_days", "30");
  const older = user({ admin: true, name: "admin-old" }), newer = user({ admin: true, name: "admin-new" });
  run("UPDATE users SET created_at = '2025-01-01 00:00:00', last_login_at = '2025-03-01 00:00:00' WHERE id = ?", older.id);
  run("UPDATE users SET created_at = '2025-01-01 00:00:00', last_login_at = '2025-04-01 00:00:00' WHERE id = ?", newer.id);
  const off = runInactivity("Scheduled", null, NOW);
  assert.deepEqual(off.map((a) => a.id), [older.id]);
  assert.equal(active(newer.id).active, 1);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Disabled inactive account (scheduled)' AND entity_id = ? AND user_id IS NULL", older.username), 1);
});

test("an account review records every decision and disables the accounts marked for it", () => {
  reset();
  setSetting("account_review_months", "6");
  const admin = user({ admin: true, name: "reviewer" }), keep = user({ name: "stays" }), go = user({ name: "leaves" });
  session(go.id);
  assert.equal(reviewStatus(NOW).never, true);
  assert.equal(reviewStatus(NOW).overdue, true);

  const decisions = new Map([
    [admin.id, { decision: "keep", note: "" }],
    [keep.id, { decision: "keep", note: "" }],
    [go.id, { decision: "disable", note: "  Left the program  " }],
  ]);
  const r = submitReview(admin, decisions, "  Quarterly review ");
  assert.deepEqual({ accounts: r.accounts, disabled: r.disabled }, { accounts: 3, disabled: 1 });
  assert.equal(active(go.id).active, 0);
  assert.equal(active(go.id).disabled_reason, "Account review: Left the program");
  assert.equal(count("SELECT 1 FROM sessions WHERE user_id = ?", go.id), 0);
  assert.equal(active(keep.id).active, 1);

  const row = reviewById(r.id)!;
  assert.deepEqual({ reviewer: row.reviewer, kept: row.kept, disabled: row.disabled, notes: row.notes }, { reviewer: admin.username, kept: 2, disabled: 1, notes: "Quarterly review" });
  assert.deepEqual(reviewLines(row).map((l) => [l.username, l.decision]).sort(), [[admin.username, "keep"], [go.username, "disable"], [keep.username, "keep"]].sort());
  assert.equal(listReviews()[0].id, r.id);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Disabled account in account review' AND entity_id = ?", go.username), 1);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Completed account review' AND entity_id = ?", String(r.id)), 1);

  const s = reviewStatus(NOW);
  assert.equal(s.never, false);
  assert.equal(s.overdue, false, "just reviewed");
  assert.equal(reviewStatus(new Date(Date.now() + 200 * 86_400_000)).overdue, true, "six months later it is due again");
});

test("an account review that breaks a rule changes nothing", () => {
  reset();
  const admin = user({ admin: true, name: "reviewer" }), other = user({ name: "someone" });
  const before = count("SELECT 1 FROM audit_log");
  const tryIt = (d: [number, string, string][]) => submitReview(admin, new Map(d.map(([id, decision, note]) => [id, { decision, note }])), "");

  assert.throws(() => tryIt([[admin.id, "keep", ""]]), /Choose Keep or Disable for .*someone/, "every active account needs a decision");
  assert.throws(() => tryIt([[admin.id, "disable", "x"], [other.id, "keep", ""]]), /cannot disable your own account/);
  assert.throws(() => tryIt([[admin.id, "keep", ""], [other.id, "disable", "  "]]), /Give a reason/);
  assert.throws(() => submitReview(other, new Map([[admin.id, { decision: "disable", note: "x" }], [other.id, { decision: "keep", note: "" }]]), ""), /At least one active administrator/);

  assert.equal(count("SELECT 1 FROM account_reviews"), 0);
  assert.equal(count("SELECT 1 FROM users WHERE active = 1"), 2);
  assert.equal(count("SELECT 1 FROM audit_log"), before);
  assert.ok(accounts().length >= 2);
});
