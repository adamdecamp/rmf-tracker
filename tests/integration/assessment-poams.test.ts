import { test } from "node:test";
import assert from "node:assert/strict";
import { run, all } from "../../src/lib/db.ts";
import { generatePoamsFromAssessment } from "../../src/lib/assessment-poams.ts";
import { user, system, role } from "./fixtures.ts";

test("POA&M items from an assessment: one per control and objective, not duplicated when a finding is reworded", () => {
  const sca = user(), outsider = user();
  const sys = system("TEST assessment poam system");
  role(sca, sys, "SCA");
  const aid = Number(run("INSERT INTO assessments(system_id, name) VALUES (?, 'TEST assessment')", sys).lastInsertRowid);
  const result = (control: string, objective: string, finding: string, verdict = "Other Than Satisfied") =>
    run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, finding, severity) VALUES (?,?,?,?,?, 'High') ON CONFLICT(assessment_id, control_id, objective_id) DO UPDATE SET finding = excluded.finding, result = excluded.result",
      aid, control, objective, verdict, finding);
  result("ac-2", "", "TEST accounts not reviewed");
  result("ac-2", "a.1", "TEST no account types");
  result("ac-2(1)", "", "TEST no automation");
  result("au-6", "", "TEST fine", "Satisfied");
  assert.throws(() => generatePoamsFromAssessment(outsider, aid), /generate POA&M items/);
  assert.deepEqual(generatePoamsFromAssessment(sca, aid), { made: 3, findings: 3 });
  const weaknesses = () => all<{ weakness: string }>("SELECT weakness FROM poam_items WHERE assessment_id = ? ORDER BY weakness", aid).map((p) => p.weakness);
  assert.deepEqual(weaknesses(), ["AC-2 a.1: TEST no account types", "AC-2(1): TEST no automation", "AC-2: TEST accounts not reviewed"]);
  // Rewording a finding and generating again makes nothing new; a new finding gets its item.
  result("ac-2", "", "TEST accounts reviewed only yearly");
  result("au-6", "", "TEST logs not reviewed");
  assert.deepEqual(generatePoamsFromAssessment(sca, aid), { made: 1, findings: 4 });
  assert.equal(weaknesses().length, 4);
  assert.ok(weaknesses().includes("AU-6: TEST logs not reviewed"));
});
