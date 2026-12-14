// External C3PAO assessors: an account that reaches one assessment, owns its results while assigned, and holds no role.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { canView, hasRole, visibleSystemIds, login, type User } from "../../src/lib/auth.ts";
import { user, system, role } from "./fixtures.ts";

const PW = "correct horse battery staple 9";
const assessment = (sys: number, by: number, targetId = "cmmc-l2-c3pao") =>
  Number(run("INSERT INTO fw_assessments(system_id, target, name, created_by) VALUES (?,?, 'TEST C3PAO assessment', ?)", sys, targetId, by).lastInsertRowid);
const input = (username: string, o: Partial<{ password: string; until: string; external_org: string }> = {}) =>
  ({ username, display_name: "TEST Assessor", email: "", external_org: o.external_org ?? "TEST C3PAO LLC", password: o.password ?? PW, until: o.until ?? "" });
const asUser = (username: string): User => get<User>("SELECT * FROM users WHERE username = ?", username)!;

test("assigning an assessor creates a role-less external account; staff accounts and self-assessments are refused", async () => {
  const { fwAssessment } = await import("../../src/lib/frameworks.ts");
  const { addAssessor, assessorAssessments, assignedAssessment } = await import("../../src/lib/c3pao.ts");
  const issm = user(), sys = system("TEST c3pao sys");
  role(issm, sys, "ISSM");
  const aid = assessment(sys, issm.id), a = fwAssessment(aid)!;
  assert.deepEqual(addAssessor(issm, a, input("c3pao.one")), { created: true, username: "c3pao.one" });
  const ext = asUser("c3pao.one");
  assert.equal(ext.external_org, "TEST C3PAO LLC");
  assert.equal(ext.is_admin, 0);
  assert.deepEqual(assessorAssessments(ext.id).map((x) => x.id), [aid]);
  assert.equal(assignedAssessment(ext, aid)?.id, aid);
  // While the SP 800-171 and CMMC module is off, the assessor reaches none of it.
  setSetting("modules_off", JSON.stringify(["frameworks"]));
  assert.deepEqual(assessorAssessments(ext.id), []);
  assert.equal(assignedAssessment(ext, aid), undefined);
  setSetting("modules_off", "[]");
  // It sees no system, and the database refuses it any role, whatever path grants one.
  assert.equal(canView(ext, sys), false);
  assert.equal(hasRole(ext, sys, ["ISSM"]), false);
  assert.deepEqual(visibleSystemIds(ext), []);
  assert.throws(() => role(ext, sys, "SCA"), /can hold no system role/);
  assert.throws(() => run("INSERT INTO org_roles(org_unit_id, user_id, role) VALUES (1, ?, 'ISSM')", ext.id), /can hold no unit role/);

  assert.throws(() => addAssessor(issm, a, input(issm.username)), /staff account/);
  const self = fwAssessment(assessment(sys, issm.id, "cmmc-l2-self"))!;
  assert.throws(() => addAssessor(issm, self, input("c3pao.two")), /Level 2 \(C3PAO\) or Level 3/);
  assert.throws(() => addAssessor(issm, a, input("c3pao.three", { until: "2001-01-01" })), /in the past/);
  assert.throws(() => addAssessor(issm, a, input("c3pao.four", { password: "short" })), /.+/);
  // An existing assessor is reused on a second assessment without a password.
  const aid2 = assessment(sys, issm.id);
  assert.deepEqual(addAssessor(issm, fwAssessment(aid2)!, input("c3pao.one", { password: "" })), { created: false, username: "c3pao.one" });
  assert.equal(assessorAssessments(ext.id).length, 2);
  // Not assigned to another system's assessment.
  const other = system("TEST c3pao other");
  assert.equal(assignedAssessment(ext, assessment(other, issm.id)), undefined);
});

test("while assigned, the assessor owns results and staff only link evidence; removing them hands results back", async () => {
  const { fwAssessment, fwResults, reqs, saveResult, saveEvidence, saveQuick, confirmCarried, importResults } = await import("../../src/lib/frameworks.ts");
  const { addAssessor, removeAssessor, assignedAssessment, evidenceIds } = await import("../../src/lib/c3pao.ts");
  const issm = user(), sys = system("TEST c3pao own");
  role(issm, sys, "ISSM");
  const art = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST policy', 'Evidence', 'p.pdf', 'p-test.pdf', 'application/pdf', 1, 'ab')", sys).lastInsertRowid);
  const aid = assessment(sys, issm.id), r = reqs("l2")[0].id, r2 = reqs("l2")[1].id;
  saveResult(issm, fwAssessment(aid)!, r2, { result: "MET", partial: false, objectives: {}, note: "staff before", artifact_ids: [] });
  addAssessor(issm, fwAssessment(aid)!, input("c3pao.own"));
  const ext = asUser("c3pao.own"), a = fwAssessment(aid)!;

  assert.throws(() => saveResult(issm, a, r, { result: "MET", partial: false, objectives: {}, note: "", artifact_ids: [] }), /theirs to record/);
  assert.deepEqual(saveQuick(issm, a, [{ req: r, result: "MET", partial: false }]).changed, 0);
  assert.throws(() => confirmCarried(issm, a, [r]), /theirs to record/);
  assert.throws(() => importResults(issm, a, "r.csv", Buffer.from(`Requirement,Result\n${r},MET\n`), false), /theirs to record/);
  // Staff link evidence; the result stays as it was.
  saveEvidence(issm, a, r2, [art]);
  assert.deepEqual([fwResults(aid).get(r2)?.result, JSON.parse(fwResults(aid).get(r2)!.artifact_ids)], ["MET", [art]]);
  assert.ok(evidenceIds(a).has(art));

  // The assessor records the result and a note, and can't change the evidence linked.
  assert.equal(saveResult(ext, a, r2, { result: "NOT MET", partial: false, objectives: {}, note: "TEST finding", artifact_ids: [] }), "NOT MET");
  assert.deepEqual([fwResults(aid).get(r2)?.note, JSON.parse(fwResults(aid).get(r2)!.artifact_ids)], ["TEST finding", [art]]);
  assert.equal(saveQuick(ext, a, [{ req: r, result: "MET", partial: false }]).changed, 1);
  const check = importResults(ext, a, "r.csv", Buffer.from(`Requirement,Result\n${r},N/A\n`), false);
  assert.equal(check.results, 1);

  // Another external account that isn't assigned can't record anything.
  addAssessor(issm, fwAssessment(assessment(sys, issm.id))!, input("c3pao.elsewhere"));
  assert.throws(() => saveResult(asUser("c3pao.elsewhere"), a, r, { result: "N/A", partial: false, objectives: {}, note: "", artifact_ids: [] }), /not assigned/);

  removeAssessor(issm, a, ext.id);
  assert.equal(assignedAssessment(ext, aid), undefined);
  assert.equal(saveResult(issm, fwAssessment(aid)!, r, { result: "N/A", partial: false, objectives: {}, note: "", artifact_ids: [] }), "N/A");
  assert.throws(() => saveResult(ext, fwAssessment(aid)!, r, { result: "MET", partial: false, objectives: {}, note: "", artifact_ids: [] }), /not assigned/);
});

test("access ends after its last day, and an assessor signs in with a password even where SSO is required", async () => {
  const { fwAssessment, resultsOwned } = await import("../../src/lib/frameworks.ts");
  const { addAssessor, assignedAssessment } = await import("../../src/lib/c3pao.ts");
  const issm = user(), sys = system("TEST c3pao until");
  role(issm, sys, "ISSM");
  const aid = assessment(sys, issm.id);
  const today = new Date().toISOString().slice(0, 10);
  addAssessor(issm, fwAssessment(aid)!, input("c3pao.until", { until: today }));
  const ext = asUser("c3pao.until");
  assert.ok(assignedAssessment(ext, aid));
  assert.equal(resultsOwned(aid, "2999-01-01"), false, "past the last day the results return to staff");
  run("UPDATE fw_assessors SET until = '2001-01-01' WHERE user_id = ?", ext.id);
  assert.equal(assignedAssessment(ext, aid), undefined);

  setSetting("oidc_enabled", "1"); setSetting("oidc_required", "1");
  try { assert.equal(login("c3pao.until", PW).user?.username, "c3pao.until"); }
  finally { setSetting("oidc_required", "0"); }
});
