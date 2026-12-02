import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceState, fitsPeriod, evidenceProblem, evidenceReviewProblem, matrix } from "../src/lib/lib-evidence-core.ts";

const today = "2026-11-30";

test("evidence state: stale past its valid-until date, unusable until accepted", () => {
  assert.equal(evidenceState({ collected_on: "2026-01-10", valid_until: "2026-06-30", review: "Accepted" }, today), "Stale");
  assert.equal(evidenceState({ collected_on: "2026-10-10", valid_until: "2027-10-10", review: "Awaiting review" }, today), "Awaiting review");
  assert.equal(evidenceState({ collected_on: "2026-10-10", valid_until: null, review: "Accepted" }, today), "Current");
  assert.equal(evidenceState({ collected_on: null, valid_until: null, review: "Accepted" }, today), "No date");
  assert.equal(evidenceState({ collected_on: "2026-10-10", valid_until: null, review: "Rejected" }, today), "Rejected");
});

test("evidence fits an assessment window only if collected by its end and still valid at its start", () => {
  const type2 = { as_of: null, period_start: "2026-01-01", period_end: "2026-06-30" };
  assert.equal(fitsPeriod({ collected_on: "2026-03-01", valid_until: null, review: "Accepted" }, type2).fits, true);
  assert.match(fitsPeriod({ collected_on: "2026-08-01", valid_until: null, review: "Accepted" }, type2).why, /after the assessment date/);
  assert.match(fitsPeriod({ collected_on: "2025-01-01", valid_until: "2025-12-31", review: "Accepted" }, type2).why, /before the period/);
  assert.equal(fitsPeriod({ collected_on: "2026-06-01", valid_until: null, review: "Accepted" }, { as_of: "2026-06-30", period_start: null, period_end: null }).fits, true, "Type 1 as of a date");
  assert.equal(fitsPeriod({ collected_on: null, valid_until: null, review: "Accepted" }, type2).fits, false);
});

test("evidence entry and two-person review", () => {
  assert.match(evidenceProblem({ kind: "Rumour", title: "x", collected_on: null, valid_until: null, today })!, /kind/);
  assert.match(evidenceProblem({ kind: "Policy", title: "x", collected_on: "2027-01-01", valid_until: null, today })!, /future/);
  assert.match(evidenceProblem({ kind: "Policy", title: "x", collected_on: "2026-05-01", valid_until: "2026-04-01", today })!, /before the collection/);
  assert.equal(evidenceProblem({ kind: "Access review", title: "Q3 review", collected_on: "2026-10-01", valid_until: "2027-01-01", today }), null);
  assert.match(evidenceReviewProblem({ review: "Accepted", addedBy: 2, reviewer: 2, note: "" })!, /Someone other/);
  assert.match(evidenceReviewProblem({ review: "Rejected", addedBy: 2, reviewer: 3, note: "" })!, /why/);
  assert.equal(evidenceReviewProblem({ review: "Accepted", addedBy: 2, reviewer: 3, note: "" }), null);
});

test("matrix cells: accepted by relationship, awaiting apart, rejected left out", () => {
  const cell = matrix([
    { control_id: 1, profile_id: 10, relation: "Full", review: "Accepted" }, { control_id: 1, profile_id: 10, relation: "Partial", review: "Accepted" },
    { control_id: 1, profile_id: 10, relation: "Full", review: "Awaiting review" }, { control_id: 1, profile_id: 10, relation: "Full", review: "Rejected" },
    { control_id: 2, profile_id: 10, relation: "Supporting", review: "Accepted" },
  ]);
  assert.deepEqual(cell(1, 10), { full: 1, partial: 1, supporting: 0, awaiting: 1 });
  assert.deepEqual(cell(2, 10), { full: 0, partial: 0, supporting: 1, awaiting: 0 });
  assert.equal(cell(3, 10), null);
});
