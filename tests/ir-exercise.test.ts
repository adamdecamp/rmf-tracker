import { test } from "node:test";
import assert from "node:assert/strict";
import { exerciseProblem, reviewOutcome, gapSeverity, type ExerciseInput } from "../src/lib/ir-exercise-core.ts";

const x = (o: Partial<ExerciseInput> = {}): ExerciseInput => ({ exercise_date: "2026-11-30", kind: "Tabletop exercise", scenario: "Ransomware", participants: "", result: "Effective", coordinated: false, findings: "", artifact_id: null, makePoam: false, ...o });
const today = "2026-12-07";

test("an exercise needs a past date, a listed kind, a scenario and a result", () => {
  assert.equal(exerciseProblem(x(), today), null);
  assert.equal(exerciseProblem(x({ exercise_date: today }), today), null, "today is fine");
  assert.match(exerciseProblem(x({ exercise_date: "2026-12-08" }), today)!, /future/);
  assert.match(exerciseProblem(x({ exercise_date: "30/11/2026" }), today)!, /date/);
  assert.match(exerciseProblem(x({ kind: "Drill" }), today)!, /kind/);
  assert.match(exerciseProblem(x({ scenario: "  " }), today)!, /scenario/);
  assert.match(exerciseProblem(x({ result: "Passed" }), today)!, /result/);
});

test("short of effective, the gaps are written down; an effective result has none for the POA&M", () => {
  assert.match(exerciseProblem(x({ result: "Effective with gaps" }), today)!, /gaps found/);
  assert.equal(exerciseProblem(x({ result: "Not effective", findings: "No on-call roster", makePoam: true }), today), null);
  assert.match(exerciseProblem(x({ makePoam: true }), today)!, /no gaps/);
});

test("review outcome and POA&M severity follow the result", () => {
  assert.deepEqual(["Effective", "Effective with gaps", "Not effective"].map(reviewOutcome), ["Completed", "Completed with findings", "Completed with findings"]);
  assert.deepEqual(["Effective with gaps", "Not effective"].map(gapSeverity), ["Moderate", "High"]);
});
