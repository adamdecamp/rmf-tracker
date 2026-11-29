import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewDateFor, stateOf, summary, nextAfterReview, editProblem, addMonths, pickerChoices } from "../src/lib/artifact-core.ts";

const today = "2026-11-28";

test("review dates", () => {
  assert.equal(reviewDateFor("2027-03-01", "Policy", today), "2027-03-01");
  assert.equal(reviewDateFor(null, "Contingency Plan", today), "2027-11-28");
  assert.equal(reviewDateFor(null, "Evidence", today), null);
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(nextAfterReview("Network Diagram", "2026-11-28"), "2027-11-28");
  assert.equal(nextAfterReview("Evidence", "2026-11-28"), "2027-11-28");
  assert.equal(nextAfterReview("Policy", "2026-11-28", 6), "2027-05-28");
});

test("states and summary", () => {
  assert.equal(stateOf({ expires_at: "2026-11-01" }, today), "Review overdue");
  assert.equal(stateOf({ expires_at: "2026-12-20" }, today), "Review due soon");
  assert.equal(stateOf({ expires_at: "2027-06-01" }, today), "Current");
  assert.equal(stateOf({ expires_at: null }, today), "No review date");
  assert.equal(stateOf({ expires_at: "2026-01-01", superseded_at: "2026-02-01" }, today), "Superseded");
  assert.deepEqual(summary([{ expires_at: "2026-11-01" }, { expires_at: "2026-12-20" }, { expires_at: null }, { expires_at: "2026-01-01", superseded_at: "x" }], today),
    { total: 3, overdue: 1, soon: 1, current: 0, undated: 1, versions: 1 });
});

test("editing", () => {
  assert.equal(editProblem({ title: "SSP v3", category: "System Security Plan", expires_at: "2027-01-01" }, today), null);
  assert.match(editProblem({ title: " ", category: "Policy", expires_at: null }, today)!, /title/);
  assert.match(editProblem({ title: "x", category: "Memo", expires_at: null }, today)!, /category/);
  assert.match(editProblem({ title: "x", category: "Policy", expires_at: "2026-01-01" }, today)!, /record a review/);
});


test("pickerChoices keeps a linked older version so saving a form keeps the link", () => {
  const cur = [{ id: 3, title: "Letter v2", superseded_at: null }, { id: 4, title: "SOP", superseded_at: null }];
  assert.deepEqual(pickerChoices(cur, []), [{ id: 3, title: "Letter v2" }, { id: 4, title: "SOP" }]);
  assert.deepEqual(pickerChoices(cur, [{ id: 2, title: "Letter", superseded_at: "2026-01-01" }, { id: 2, title: "Letter", superseded_at: "2026-01-01" }, { id: 3, title: "Letter v2", superseded_at: null }]),
    [{ id: 3, title: "Letter v2" }, { id: 4, title: "SOP" }, { id: 2, title: "Letter (older version)" }], "once each, current ones not repeated");
});
