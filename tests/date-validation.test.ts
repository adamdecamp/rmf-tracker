// Dates typed into forms, sent to the API or read from workbooks must be real days: 2026-02-31 has the right shape but
// no date function can read it, so a record holding it drops out of due-date and overdue checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applicabilityProblem } from "../src/lib/applicability-core.ts";
import { assignmentProblem } from "../src/lib/profile-assess-core.ts";
import { ocrProblem } from "../src/lib/fedramp-ocr-core.ts";
import { exerciseProblem } from "../src/lib/ir-exercise-core.ts";

const today = "2026-12-09";
test("a well-shaped date that doesn't exist is refused", () => {
  for (const bad of ["2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10"]) {
    assert.equal(applicabilityProblem({ decision: "Under review", rationale: "", review_by: bad, today }), "Review by: enter a date.", bad);
    assert.equal(assignmentProblem({ refs: ["R1"], due: bad, today, periodEnd: null }), "Due: enter a date.", bad);
    assert.equal(ocrProblem("2026-10-01", bad), "Enter the period's dates.", bad);
  }
  const ex = { kind: "Tabletop exercise", scenario: "x", participants: "", result: "Effective", coordinated: false, findings: "", artifact_id: null, makePoam: false };
  assert.equal(exerciseProblem({ ...ex, exercise_date: "2026-02-31" }, today), "Enter the exercise date.");
});

test("real dates still pass, including Feb 29 in a leap year", () => {
  assert.equal(applicabilityProblem({ decision: "Under review", rationale: "", review_by: "2028-02-29", today }), null);
  assert.equal(assignmentProblem({ refs: ["R1"], due: "2027-04-30", today, periodEnd: null }), null);
  assert.equal(ocrProblem("2026-10-01", "2026-12-31"), null);
});

test("more date checks refuse days that don't exist", async () => {
  const { scnProblem, parseScn } = await import("../src/lib/fedramp-scn-core.ts");
  const { acceptanceProblem } = await import("../src/lib/risk-core.ts");
  const { pentestProblem } = await import("../src/lib/pentest-core.ts");
  assert.equal(scnProblem({ ...parseScn(null), plannedStart: "2027-02-30" }), "Enter dates as dates.");
  assert.equal(scnProblem({ ...parseScn(null), plannedStart: "2027-02-28" }), null);
  assert.equal(acceptanceProblem({ rationale: "Compensating controls in place.", expires: "2027-02-30", today }), "Set when the acceptance expires.");
  assert.equal(acceptanceProblem({ rationale: "Compensating controls in place.", expires: "2027-02-28", today }), null);
  const pt = { title: "Annual test", kind: "Penetration test", roe_approved_on: null, roe_approved_by: "", start_on: "2027-04-31", end_on: null, report_on: null } as unknown as Parameters<typeof pentestProblem>[0];
  assert.equal(pentestProblem(pt), "Start: enter a date.");
  assert.equal(pentestProblem({ ...pt, start_on: "2027-04-30" }), null);
});
