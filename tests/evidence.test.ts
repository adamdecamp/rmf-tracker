import { test } from "node:test";
import assert from "node:assert/strict";
import { overdue, createProblem, respondProblem, reviewProblem, tally, type Request } from "../src/lib/evidence-core.ts";

const today = "2026-11-28";
const r = (o: Partial<Request> = {}): Request => ({ status: "Open", due_date: "2026-12-05", requested_by: 1, assignee_id: 2, responded_by: null, ...o });

test("creating", () => {
  assert.match(createProblem({ title: " ", due_date: null, today, assigneeHasRole: true })!, /evidence is needed/);
  assert.match(createProblem({ title: "AC-2 account list", due_date: "2026-11-01", today, assigneeHasRole: true })!, /past/);
  assert.match(createProblem({ title: "AC-2 account list", due_date: null, today, assigneeHasRole: false })!, /role on this system/);
  assert.equal(createProblem({ title: "AC-2 account list", due_date: "2026-12-05", today, assigneeHasRole: true }), null);
});

test("responding and reviewing", () => {
  assert.match(respondProblem(r(), { response: "", files: 0 })!, /response or attach/);
  assert.equal(respondProblem(r(), { response: "", files: 1 }), null);
  assert.equal(respondProblem(r({ status: "Returned" }), { response: "Updated list attached", files: 0 }), null);
  assert.match(respondProblem(r({ status: "Accepted" }), { response: "x", files: 0 })!, /not waiting/);
  const sub = r({ status: "Submitted", responded_by: 2 });
  assert.match(reviewProblem(r(), 1, true, true, "")!, /submitted response/);
  assert.match(reviewProblem(sub, 1, false, true, "")!, /SCA/);
  assert.match(reviewProblem(sub, 2, true, true, "")!, /another assessor/);
  assert.match(reviewProblem(sub, 1, true, false, " ")!, /what is missing/);
  assert.equal(reviewProblem(sub, 1, true, false, "Need the privileged account list too"), null);
  assert.equal(reviewProblem(sub, 1, true, true, ""), null);
});

test("overdue and tally", () => {
  assert.equal(overdue(r({ due_date: "2026-11-27" }), today), true);
  assert.equal(overdue(r({ due_date: "2026-11-27", status: "Submitted" }), today), false, "waiting on the assessor, not the team");
  assert.equal(overdue(r({ due_date: null }), today), false);
  assert.deepEqual(tally([r({ due_date: "2026-11-01" }), r({ status: "Returned" }), r({ status: "Submitted" }), r({ status: "Accepted" }), r({ status: "Cancelled" })], today), { open: 2, overdue: 1, submitted: 1, accepted: 1 });
});
