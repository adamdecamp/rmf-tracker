import { test } from "node:test";
import assert from "node:assert/strict";
import { periodProblem, resultProblem, assessmentScore, carryForward, isFormal } from "../src/lib/profile-assess-core.ts";

test("SOC 2 Type 1 is as of a date and Type 2 covers a period", () => {
  assert.match(periodProblem({ type: "SOC 2 Type 1", as_of: null, period_start: null, period_end: null })!, /as of a date/);
  assert.match(periodProblem({ type: "SOC 2 Type 1", as_of: "2026-06-30", period_start: "2026-01-01", period_end: "2026-06-30" })!, /not a period/);
  assert.equal(periodProblem({ type: "SOC 2 Type 1", as_of: "2026-06-30", period_start: null, period_end: null }), null);
  assert.match(periodProblem({ type: "SOC 2 Type 2", as_of: null, period_start: "2026-01-01", period_end: null })!, /covers a period/);
  assert.equal(periodProblem({ type: "SOC 2 Type 2", as_of: null, period_start: "2026-01-01", period_end: "2026-06-30" }), null);
  assert.match(periodProblem({ type: "Internal readiness", as_of: null, period_start: "2026-06-30", period_end: "2026-01-01" })!, /ends before/);
  assert.match(periodProblem({ type: "Guesswork", as_of: null, period_start: null, period_end: null })!, /type/);
  assert.equal(isFormal("SOC 2 Type 2"), true); assert.equal(isFormal("Internal readiness"), false);
});

test("results: not applicable needs a justification, a shortfall needs a note", () => {
  assert.match(resultProblem({ result: "Not applicable", justification: "", note: "" })!, /justification/);
  assert.equal(resultProblem({ result: "Not applicable", justification: "No cardholder data in scope.", note: "" }), null);
  assert.match(resultProblem({ result: "Partially satisfied", justification: "", note: "" })!, /what is missing/);
  assert.equal(resultProblem({ result: "Satisfied", justification: "", note: "" }), null);
  assert.match(resultProblem({ result: "Compliant", justification: "", note: "" })!, /Choose a result/);
});

test("score: not assessed stays in the denominator, not applicable leaves it, evidence gaps are reported", () => {
  const s = assessmentScore(["1", "2", "3", "4", "5", "6"], [
    { ref: "1", result: "Satisfied", evidence: "Reviewed" }, { ref: "2", result: "Satisfied", evidence: "Not collected" },
    { ref: "3", result: "Partially satisfied", evidence: "Stale" }, { ref: "4", result: "Not satisfied", evidence: "Collected" },
    { ref: "5", result: "Not applicable", evidence: "Not collected" },
  ]);
  assert.deepEqual({ sat: s.satisfied, part: s.partial, not: s.notSatisfied, na: s.na, na2: s.notAssessed, inScope: s.inScope, pct: s.pct, miss: s.evidenceMissing, stale: s.evidenceStale },
    { sat: 2, part: 1, not: 1, na: 1, na2: 1, inScope: 5, pct: 40, miss: 1, stale: 1 });
  assert.match(s.explain, /2 of 5 in-scope requirements satisfied/);
  assert.match(s.explain, /1 not yet assessed \(counted as not passing\)/);
  assert.match(s.explain, /not an audit opinion/);
  assert.equal(assessmentScore(["1", "2"], []).pct, 0, "no results recorded is 0%, never a pass");
});

test("carry forward: earlier results are only a reference; added and dropped requirements are listed", () => {
  const c = carryForward([{ ref: "A.5.1", result: "Satisfied" }, { ref: "A.5.2", result: "Not satisfied" }, { ref: "A.9.1", result: "Satisfied" }], ["A.5.1", "A.5.2", "A.5.7"]);
  assert.deepEqual(c.carried, [{ ref: "A.5.1", previously: "Satisfied" }, { ref: "A.5.2", previously: "Not satisfied" }]);
  assert.deepEqual(c.added, ["A.5.7"]);
  assert.deepEqual(c.dropped, ["A.9.1"]);
});
