import { test } from "node:test";
import assert from "node:assert/strict";
import { lastActivity, inactiveToDisable, reviewDue, checkReview, daysSince, type Account } from "../src/lib/account-review-core.ts";

const now = new Date("2026-11-28T12:00:00Z");
const acct = (id: number, o: Partial<Account> = {}): Account => ({
  id, username: `u${id}`, display_name: `User ${id}`, email: null, is_admin: 0, active: 1, created_at: "2026-01-01 00:00:00",
  last_login_at: null, reenabled_at: null, inactivity_exempt: 0, roles: null, ...o,
});

test("last activity is the latest of sign-in, creation and re-enabling", () => {
  assert.equal(lastActivity(acct(1, { last_login_at: "2026-10-01 08:00:00", reenabled_at: "2026-11-01T09:00:00.000Z" })), "2026-11-01 09:00:00");
  assert.equal(lastActivity(acct(1)), "2026-01-01 00:00:00");
  assert.equal(daysSince("2026-10-24 12:00:00", now), 35);
});

test("inactive accounts are disabled; exempt, disabled and recent ones are not; one admin always stays", () => {
  const list = [
    acct(1, { is_admin: 1, last_login_at: "2026-11-27 10:00:00" }),
    acct(2, { last_login_at: "2026-10-01 10:00:00" }),
    acct(3, { last_login_at: "2026-10-01 10:00:00", inactivity_exempt: 1 }),
    acct(4, { last_login_at: "2026-10-01 10:00:00", active: 0 }),
    acct(5, { created_at: "2026-11-20 00:00:00" }),
    acct(6, { last_login_at: "2026-10-01 10:00:00", reenabled_at: "2026-11-25 00:00:00" }),
  ];
  assert.deepEqual(inactiveToDisable(list, now, 35).map((a) => a.id), [2]);
  const admins = [acct(1, { is_admin: 1, last_login_at: "2026-08-01 10:00:00" }), acct(2, { is_admin: 1, last_login_at: "2026-09-01 10:00:00" }), acct(3, { last_login_at: "2026-09-01 10:00:00" })];
  assert.deepEqual(inactiveToDisable(admins, now, 35).map((a) => a.id), [1, 3], "the most recently active admin is kept");
});

test("review due dates", () => {
  assert.deepEqual(reviewDue(null, 3, now), { due: "2026-11-28", overdue: true, never: true });
  assert.deepEqual(reviewDue("2026-08-31 10:00:00", 3, now), { due: "2026-11-30", overdue: false, never: false });
  assert.deepEqual(reviewDue("2025-11-30 10:00:00", 12, now), { due: "2026-11-30", overdue: false, never: false });
  assert.equal(reviewDue("2026-05-31 10:00:00", 3, now).due, "2026-08-31");
  assert.equal(reviewDue("2026-07-31", 1, now).overdue, true);
});

test("review submissions are checked", () => {
  const list = [acct(1, { is_admin: 1 }), acct(2), acct(3, { active: 0 })];
  const m = (e: [number, string, string][]) => new Map(e.map(([id, decision, note]) => [id, { decision, note }]));
  assert.match(checkReview(list, m([[1, "keep", ""]]), 1).error!, /User 2/);
  assert.match(checkReview(list, m([[1, "disable", "x"], [2, "keep", ""]]), 1).error!, /your own/);
  assert.match(checkReview(list, m([[1, "keep", ""], [2, "disable", " "]]), 1).error!, /reason/);
  assert.match(checkReview([acct(1, { is_admin: 1 }), acct(2, { is_admin: 1 })], m([[1, "disable", "left"], [2, "disable", "left"]]), 9).error!, /administrator/);
  const ok = checkReview(list, m([[1, "keep", ""], [2, "disable", "Transferred"]]), 1);
  assert.deepEqual(ok.lines!.map((l) => [l.user_id, l.decision, l.note]), [[1, "keep", ""], [2, "disable", "Transferred"]]);
});
