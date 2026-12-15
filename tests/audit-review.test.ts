// Audit record review (AU-6): which entries are notable, repeated failures, the reviewer's own entries, and when it's due.
import { test } from "node:test";
import assert from "node:assert/strict";
import { categorize, summarize, reviewDue, clampEvery, auditReviewReminder, subjectOf, REPEAT_THRESHOLD, type ReviewEntry } from "../src/lib/audit-review-core.ts";

let n = 0;
const e = (action: string, o: Partial<ReviewEntry> = {}): ReviewEntry => ({ id: ++n, at: `2026-12-01 10:${String(n % 60).padStart(2, "0")}:00`, user_id: 1, username: "alice", system_id: null, action, details: null, ...o });

test("actions fall into the category a reviewer would look for", () => {
  assert.equal(categorize("Login failed"), "signin");
  assert.equal(categorize("Two-factor code refused"), "signin");
  assert.equal(categorize("Directory sign-in refused"), "signin");
  assert.equal(categorize("SSO sign-in failed"), "signin", "a failed sign-in is a sign-in, not a job failure");
  assert.equal(categorize("Updated audit retention settings"), "audit", "audit settings are the audit trail, not general settings");
  assert.equal(categorize("Verified audit log chain"), "audit");
  assert.equal(categorize("Updated session settings"), "settings");
  assert.equal(categorize("Created user"), "account");
  assert.equal(categorize("Turned off two-factor sign-in"), "account");
  assert.equal(categorize("Revoked API token"), "account");
  assert.equal(categorize("Possible spillage blocked"), "spill");
  assert.equal(categorize("Backup failed (scheduled)"), "failure");
  assert.equal(categorize("Deleted risk"), "delete");
  assert.equal(categorize("Exported organization POA&M"), "export");
  assert.equal(categorize("Exported audit log"), "audit");
  assert.equal(categorize("Updated control implementation"), null);
  assert.equal(categorize("Login (SSO)"), null, "a successful sign-in is routine");
});

test("summary: groups in reading order, repeated failures by typed name, own entries and actors", () => {
  const rows = [
    e("Updated control implementation"),
    ...Array.from({ length: REPEAT_THRESHOLD }, () => e("Login failed", { user_id: null, username: "system", details: JSON.stringify({ username: "BOB" }) })),
    e("Login failed", { user_id: null, username: "system", details: JSON.stringify({ username: "carol" }) }),
    e("Exported account roster", { user_id: 2, username: "dave" }),
    e("Created user"),
    e("Updated audit forwarding settings"),
  ];
  const s = summarize(rows, 1);
  assert.equal(s.total, rows.length);
  assert.equal(s.notable, rows.length - 1);
  assert.deepEqual(s.groups.map((g) => g.id), ["audit", "signin", "account", "export"]);
  assert.deepEqual(s.repeated.map((r) => [r.who, r.count]), [["bob", REPEAT_THRESHOLD]], "names are folded to lower case; one failure isn't called out");
  assert.equal(s.own, 2, "alice made the user and the forwarding change");
  assert.deepEqual(s.actors, [{ who: "alice", count: 2 }, { who: "dave", count: 1 }], "system isn't an actor");
  assert.equal(s.fromId, rows[0].id); assert.equal(s.toId, rows.at(-1)!.id);
  assert.equal(s.groups.find((g) => g.id === "signin")!.shown[0].id, rows[6].id, "newest first");
  assert.equal(subjectOf(e("x", { details: "not json" })), "alice");
  assert.equal(summarize([], 1).fromId, null);
});

test("due dates and the reminder", () => {
  assert.deepEqual(reviewDue(null, 30, "2026-12-15"), { state: "Never reviewed", due: null });
  assert.deepEqual(reviewDue("2026-12-01 09:00:00", 30, "2026-12-15"), { state: "Current", due: "2026-12-31" });
  assert.equal(reviewDue("2026-12-01 09:00:00", 30, "2026-12-26").state, "Due soon");
  assert.equal(reviewDue("2026-12-01 09:00:00", 7, "2026-12-09").state, "Overdue");
  assert.equal(clampEvery("0"), 1); assert.equal(clampEvery("999"), 365); assert.equal(clampEvery("x"), 30);
  assert.equal(auditReviewReminder("2026-12-01", 7, 0, [1], "2026-12-20"), null, "nothing waiting");
  assert.equal(auditReviewReminder("2026-12-14", 7, 5, [1], "2026-12-15"), null, "not due");
  assert.equal(auditReviewReminder(null, 7, 5, [], "2026-12-15"), null, "no administrators");
  const r = auditReviewReminder("2026-12-01", 7, 5, [1, 2], "2026-12-15")!;
  assert.deepEqual(r.users, [1, 2]); assert.equal(r.kind, "Review");
  assert.match(r.title, /due 2026-12-08: 5 audit entries are waiting/);
});
