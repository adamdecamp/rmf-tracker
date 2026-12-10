// Date fields are checked as real calendar days, not only by shape: 2027-02-30 and 2027-13-01 are refused everywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { exerciseProblem } from "../src/lib/ir-exercise-core.ts";
import { applicabilityProblem } from "../src/lib/applicability-core.ts";
import { ocrProblem } from "../src/lib/fedramp-ocr-core.ts";
import { assignmentProblem } from "../src/lib/profile-assess-core.ts";
import { frEvidenceProblem, frResponseProblem } from "../src/lib/fedramp26-core.ts";

const BAD = ["2027-02-30", "2027-13-01", "2026-04-31", "2027-02-29"];

test("validators refuse days that don't exist and accept real ones", () => {
  const ex = { kind: "Tabletop", scenario: "Ransomware", participants: "IR team", result: "Satisfactory", coordinated: false, findings: "", artifact_id: null, makePoam: false };
  for (const d of BAD) {
    assert.equal(exerciseProblem({ ...ex, exercise_date: d }, "2030-01-01"), "Enter the exercise date.", d);
    assert.equal(applicabilityProblem({ decision: "Under review", rationale: "", review_by: d, today: "2026-01-01" }), "Review by: enter a date.", d);
    assert.equal(ocrProblem(d, "2027-03-31"), "Enter the period's dates.", d);
    assert.equal(assignmentProblem({ refs: ["R1"], due: d, today: "2026-01-01", periodEnd: null }), "Due: enter a date.", d);
    assert.equal(frEvidenceProblem([{ type: "Document", description: "x", date: d }], ["Document"]), "Enter the evidence date as a date.", d);
    assert.equal(frResponseProblem({ kind: "FRR", stance: "", explanation: "", verified_by: "", verified_on: d }), "Verified on: enter a date.", d);
  }
  assert.notEqual(exerciseProblem({ ...ex, exercise_date: "2028-02-29" }, "2030-01-01"), "Enter the exercise date.", "a leap day is real");
  assert.equal(applicabilityProblem({ decision: "Under review", rationale: "", review_by: "2027-02-28", today: "2026-01-01" }), null);
  assert.notEqual(ocrProblem("2027-01-01", "2027-03-31"), "Enter the period's dates.");
  assert.notEqual(frResponseProblem({ kind: "FRR", stance: "", explanation: "", verified_by: "Pat Lee", verified_on: "2026-12-31" }), "Verified on: enter a date.");
});
