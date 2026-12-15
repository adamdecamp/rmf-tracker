// Audit record review against the database: the pending range, sign-off, the out-of-date check, and the reminder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { q } from "../../src/lib/db.ts";
import { audit } from "../../src/lib/auth.ts";
import { reviewState, recordReview, reviewHistory, pendingEntries, saveReviewEvery } from "../../src/lib/audit-review.ts";
import { gatherReminders } from "../../src/lib/reminders.ts";
import { user } from "./fixtures.ts";

const admin = user({ admin: true, name: "aurev-admin" });
const other = user({ admin: true, name: "aurev-other" });
const today = new Date().toISOString().slice(0, 10);

test("a review covers the entries since the last one, up to what the reviewer saw", async () => {
  audit(null, "Login failed", { details: { username: "aurev-guess" } });
  audit(other, "Created user");
  let st = await reviewState(admin);
  assert.ok(st.summary.total >= 2);
  assert.ok(st.summary.groups.some((g) => g.id === "signin") && st.summary.groups.some((g) => g.id === "account"));
  const seen = st.summary.toId!;
  audit(other, "Deleted risk"); // written after the page loaded: left for the next review
  await assert.rejects(recordReview(admin, { toId: seen, notes: " ", followUp: "", needsFollowUp: false }), /what you looked at/);
  await assert.rejects(recordReview(admin, { toId: seen, notes: "ok", followUp: "", needsFollowUp: true }), /follow-up/);
  const r = await recordReview(admin, { toId: seen, notes: "Checked. One failed guess.", followUp: "", needsFollowUp: false });
  assert.equal(r.chainOk, true);
  const h = (await reviewHistory())[0];
  assert.equal(h.to_id, seen); assert.equal(h.reviewer, admin.display_name); assert.equal(h.chain_ok, 1); assert.ok(h.head_hash);
  await assert.rejects(recordReview(admin, { toId: seen, notes: "again", followUp: "", needsFollowUp: false }), /already reviewed/);
  const pending = await pendingEntries();
  assert.ok(pending.some((e) => e.action === "Deleted risk"));
  assert.ok(pending.some((e) => e.action === "Recorded audit record review"), "the review itself is reviewed next time");
  assert.ok(pending.every((e) => e.id > seen));
  st = await reviewState(admin);
  assert.equal(st.due.state, "Current");
});

test("administrators are reminded once a review is overdue", async () => {
  assert.ok(!gatherReminders(today).some((r) => r.kind === "Review" && r.path === "/admin/audit/review"), "just reviewed");
  await q.run("UPDATE audit_reviews SET reviewed_at = datetime('now', '-40 days')");
  saveReviewEvery(admin, 30);
  const rem = gatherReminders(today).find((r) => r.path === "/admin/audit/review");
  assert.ok(rem && rem.users?.includes(admin.id) && rem.users.includes(other.id));
  assert.match(rem.title, /audit entr(y is|ies are) waiting \(AU-6\)/);
});
