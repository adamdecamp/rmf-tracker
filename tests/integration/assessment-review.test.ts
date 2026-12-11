import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, submitAssessment, completeAssessment, returnAssessment, assessmentsToReview, reopenAssessment } from "../../src/lib/profile-assess.ts";
import { user, system, role, unit, unitRole } from "./fixtures.ts";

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

test("the review rule is chosen per system: single-person completes on submit; only an admin or the system's ISSM sets it", async () => {
  const { setReviewRule, reviewRule, reviewRules } = await import("../../src/lib/profile-assess.ts");
  const admin = user({ admin: true }), issm = user(), sca = user(), otherIssm = user();
  const one = system("TEST rule single"), two = system("TEST rule two");
  role(issm, one, "ISSM"); role(sca, one, "SCA"); role(otherIssm, two, "ISSM");
  assert.equal(reviewRule(one), "two-person", "two-person unless chosen otherwise");
  assert.throws(() => setReviewRule(sca, one, "single"), /Only an administrator, or the system's ISSM/);
  assert.throws(() => setReviewRule(otherIssm, one, "single"), /Only an administrator, or the system's ISSM/, "an ISSM of another system can't");
  assert.throws(() => setReviewRule(issm, null, "single"), /Only an administrator sets the rule for organization-wide/);
  assert.throws(() => setReviewRule(issm, one, "none"), /Choose two-person, single-person, or follow the rule above/);
  setReviewRule(issm, one, "single");
  assert.equal(reviewRule(one), "single"); assert.equal(reviewRule(two), "two-person", "other systems keep their own rule");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Set the framework assessment review rule' AND system_id = ?", one));
  const rows = reviewRules(issm);
  assert.equal(rows[0].system_id, null); assert.equal(rows[0].editable, false);
  assert.equal(rows.find((x) => x.system_id === one)?.editable, true);
  assert.equal(rows.some((x) => x.system_id === two), false, "only systems the user can see");

  const p = importProfile(admin, { family: "test-rule", title: "TEST rule", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const mk = (s: number) => createAssessment(admin, { profile_id: p.id, system_id: s, name: `TEST rule ${s}`, type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  const a1 = mk(one), a2 = mk(two);
  assert.equal(submitAssessment(issm, a1.id, ""), "Completed");
  const d = get<{ status: string; completed_by: number; review_rule: string }>("SELECT status, completed_by, review_rule FROM profile_assessments WHERE id = ?", a1.id)!;
  assert.deepEqual([d.status, d.completed_by, d.review_rule], ["Completed", issm.id, "single"]);
  assert.equal(submitAssessment(otherIssm, a2.id, ""), "In review", "the other system is still two-person");
  completeAssessment(admin, a2.id);
  assert.equal(get<{ review_rule: string }>("SELECT review_rule FROM profile_assessments WHERE id = ?", a2.id)!.review_rule, "two-person");

  // Organization-wide assessments follow the organization's rule, set by an administrator.
  setReviewRule(admin, null, "single");
  const org = createAssessment(admin, { profile_id: p.id, system_id: null, name: "TEST rule org", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  assert.equal(submitAssessment(admin, org.id, ""), "Completed");
  setReviewRule(admin, null, "two-person");
});

test("a waiting review keeps the two-person rule it was submitted under; waiting reviews remind the reviewers, not the submitter", async () => {
  const { setReviewRule, reviewReminderRows, assessmentsToReview: toReview } = await import("../../src/lib/profile-assess.ts");
  const { run } = await import("../../src/lib/db.ts");
  const admin = user({ admin: true }), issm = user(), sca = user();
  const sys = system("TEST rule switch");
  role(issm, sys, "ISSM"); role(sca, sys, "SCA");
  // An SCA appointed for the system's organization unit may approve it too, so is reminded as well.
  const unitSca = user(), un = unit("TEST rule switch unit");
  run("UPDATE systems SET org_unit_id = ? WHERE id = ?", un, sys);
  unitRole(unitSca, un, "SCA");
  const p = importProfile(admin, { family: "test-switch", title: "TEST switch", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST switch", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  assert.equal(submitAssessment(issm, a.id, ""), "In review");
  run("UPDATE profile_assessments SET submitted_at = datetime('now', '-9 days') WHERE id = ?", a.id);
  const rem = reviewReminderRows().find((r) => r.id === a.id)!;
  assert.equal(rem.urgency, "Due soon"); assert.ok(rem.users.includes(sca.id) && rem.users.includes(admin.id) && rem.users.includes(unitSca.id)); assert.ok(!rem.users.includes(issm.id), "never the submitter");
  assert.throws(() => completeAssessment(issm, a.id), /Someone other than the person who submitted it/);
  // Switching the rule doesn't let the submitter approve what they submitted under two-person review.
  setReviewRule(issm, sys, "single");
  assert.equal(toReview(issm).some((x) => x.id === a.id), false);
  assert.throws(() => completeAssessment(issm, a.id), /Someone other than the person who submitted it/);
  completeAssessment(sca, a.id);
  assert.equal(get<{ review_rule: string }>("SELECT review_rule FROM profile_assessments WHERE id = ?", a.id)!.review_rule, "two-person");
  assert.equal(reviewReminderRows().some((r) => r.id === a.id), false);
});

test("business units set a review rule their systems inherit; a system's own choice wins; every review step is kept", async () => {
  const { setReviewRule, reviewRuleInfo, reviewRules, reviewLog } = await import("../../src/lib/profile-assess.ts");
  const admin = user({ admin: true }), unitIssm = user(), sysIssm = user(), sca = user(), other = user();
  const top = unit("TEST rules top"), child = unit("TEST rules child", top), elsewhere = unit("TEST rules elsewhere");
  const sys = system("TEST rules inherit", child);
  unitRole(unitIssm, top, "ISSM"); role(sysIssm, sys, "ISSM"); role(sca, sys, "SCA"); unitRole(other, elsewhere, "ISSM");
  assert.equal(reviewRuleInfo(sys).from, "the organization");
  assert.throws(() => setReviewRule(other, null, "single", child), /Only an administrator, or an ISSM of this business unit or one above it/);
  setReviewRule(unitIssm, null, "single", top);
  assert.deepEqual([reviewRuleInfo(sys).rule, reviewRuleInfo(sys).from], ["single", "TEST rules top"], "inherited down the tree");
  setReviewRule(sysIssm, sys, "two-person");
  assert.deepEqual([reviewRuleInfo(sys).rule, reviewRuleInfo(sys).from], ["two-person", "this system"]);
  setReviewRule(sysIssm, sys, "inherit");
  assert.equal(reviewRuleInfo(sys).rule, "single", "clearing the system's choice follows the unit again");
  assert.throws(() => setReviewRule(admin, null, "inherit"), /Choose two-person or single-person/, "the organization has no rule above it");
  const rows = reviewRules(sysIssm);
  assert.equal(rows.find((r) => r.system_id === sys)?.from, "TEST rules top");
  assert.equal(rows.find((r) => r.unit_id === top)?.editable, false);

  // The review history keeps every step and note, not only the latest.
  setReviewRule(unitIssm, null, "two-person", top);
  const p = importProfile(admin, { family: "test-log", title: "TEST log", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const a = createAssessment(sysIssm, { profile_id: p.id, system_id: sys, name: "TEST log", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  submitAssessment(sysIssm, a.id, ""); returnAssessment(sca, a.id, "TEST first note");
  submitAssessment(sysIssm, a.id, ""); returnAssessment(sca, a.id, "TEST second note");
  submitAssessment(sysIssm, a.id, ""); completeAssessment(sca, a.id, "TEST approved");
  reopenAssessment(admin, a.id, "TEST reopen");
  assert.deepEqual(reviewLog(a.id).map((x) => [x.action, x.note]), [["Submitted", ""], ["Returned", "TEST first note"], ["Submitted", ""], ["Returned", "TEST second note"], ["Submitted", ""], ["Approved", "TEST approved"], ["Reopened", "TEST reopen"]]);
});
