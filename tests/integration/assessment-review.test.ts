import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, submitAssessment, completeAssessment, returnAssessment, assessmentsToReview, reopenAssessment } from "../../src/lib/profile-assess.ts";
import { user, system, role } from "./fixtures.ts";

const r = { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" };

test("completion is two-person: submit, then someone else approves or returns it; read-only while in review", () => {
  const admin = user({ admin: true }), issm = user(), sca = user(), viewer = user();
  const sys = system("TEST review system");
  role(issm, sys, "ISSM"); role(sca, sys, "SCA"); role(viewer, sys, "VIEW");
  const p = importProfile(admin, { family: "test-review", title: "TEST review", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST review", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  saveResult(issm, a.id, "R1", r);
  assert.throws(() => completeAssessment(sca, a.id), /submitted for review/, "nothing completes without a submission");
  submitAssessment(issm, a.id, "");
  assert.throws(() => saveResult(issm, a.id, "R1", r), /read-only until it is approved or returned/);
  assert.throws(() => completeAssessment(issm, a.id), /Someone other than the person who submitted it/);
  assert.throws(() => completeAssessment(viewer, a.id), /Only an administrator, or the system's ISSM or SCA/);
  assert.deepEqual(assessmentsToReview(sca).map((x) => x.id), [a.id]);
  assert.deepEqual(assessmentsToReview(issm).filter((x) => x.id === a.id), [], "the submitter doesn't see their own");
  assert.throws(() => returnAssessment(sca, a.id, " "), /Say what needs changing/);
  returnAssessment(sca, a.id, "TEST attach the access review");
  assert.equal(get<{ status: string; review_note: string }>("SELECT status, review_note FROM profile_assessments WHERE id = ?", a.id)!.status, "In progress");
  saveResult(issm, a.id, "R1", { ...r, evidence_ref: "TEST-1" });
  submitAssessment(issm, a.id, "");
  completeAssessment(sca, a.id, "TEST looks right");
  const done = get<{ status: string; completed_by: number; submitted_by: number }>("SELECT status, completed_by, submitted_by FROM profile_assessments WHERE id = ?", a.id)!;
  assert.deepEqual([done.status, done.completed_by, done.submitted_by], ["Completed", sca.id, issm.id]);
  assert.throws(() => saveResult(issm, a.id, "R1", r), /completed and read-only/);
  reopenAssessment(admin, a.id, "TEST correction");
  assert.equal(get<{ status: string }>("SELECT status FROM profile_assessments WHERE id = ?", a.id)!.status, "In progress");
});
