import { test } from "node:test";
import assert from "node:assert/strict";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, raiseProfilePoams, completeAssessment, submitAssessment, openAssessmentsFor } from "../../src/lib/profile-assess.ts";
import { user, system, role } from "./fixtures.ts";

test("dashboard: open assessments the user can see, with shortfalls lacking an open POA&M item", () => {
  const admin = user({ admin: true }), issm = user(), other = user();
  const a = system("TEST dash A"), b = system("TEST dash B");
  role(issm, a, "ISSM"); role(other, b, "ISSM");
  const p = importProfile(admin, { family: "test-dash", title: "TEST dash", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\nR2,TEST,TEST\n") });
  const x = createAssessment(issm, { profile_id: p.id, system_id: a, name: "TEST dash open", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  saveResult(issm, x.id, "R1", { result: "Not satisfied", implementation: "Planned", evidence: "Not collected", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "Open", justification: "", note: "TEST" });
  const mine = openAssessmentsFor(issm).filter((o) => o.a.name.startsWith("TEST dash"));
  assert.equal(mine.length, 1); assert.equal(mine[0].unraised, 1); assert.equal(mine[0].sc.notAssessed, 1);
  assert.equal(openAssessmentsFor(other).filter((o) => o.a.name.startsWith("TEST dash")).length, 0, "not visible from another system");
  raiseProfilePoams(issm, x.id);
  assert.equal(openAssessmentsFor(issm).find((o) => o.a.id === x.id)!.unraised, 0);
  submitAssessment(issm, x.id, ""); completeAssessment(admin, x.id);
  assert.equal(openAssessmentsFor(issm).filter((o) => o.a.id === x.id).length, 0, "completed ones leave the dashboard");
});
