// A completed CMMC assessment's cited evidence stays held for six years, even if the assessment is reopened, its
// evidence is unlinked, or someone tries to delete it while reopened.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("reopening a completed CMMC assessment doesn't release its evidence or let it be deleted", async () => {
  const { reqs, fwAssessment, completeFwAssessment, reopenFwAssessment, deleteFwAssessment, deletionBlocked, setStatusDate } = await import("../../src/lib/frameworks.ts");
  const admin = user({ admin: true }), sys = system("TEST cmmc retention");
  const art = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST evidence', 'Evidence', 'e.pdf', 'e-test.pdf', 'application/pdf', 1, '00')", sys).lastInsertRowid);
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, created_by) VALUES (?, 'cmmc-l1', 'TEST L1 self-assessment', ?)", sys, admin.id).lastInsertRowid);
  const rq = reqs("l1");
  for (const r of rq) run("INSERT INTO fw_results(assessment_id, req_id, result, artifact_ids) VALUES (?,?, 'MET', ?)", aid, r.id, r.id === rq[0].id ? JSON.stringify([art]) : "[]");

  assert.match(deletionBlocked(sys, art) ?? "", /still in progress/, "held while the assessment is in progress");
  completeFwAssessment(admin, fwAssessment(aid)!, "2026-11-01", "2026-11-02");
  const done = get<{ retain_until: string; retained_artifacts: string }>("SELECT retain_until, retained_artifacts FROM fw_assessments WHERE id = ?", aid)!;
  assert.deepEqual([done.retain_until, JSON.parse(done.retained_artifacts)], ["2032-11-02", [art]]);
  assert.match(deletionBlocked(sys, art) ?? "", /can't be deleted before 2032-11-02/);

  // Reopen, unlink the evidence: before this change the hold went away here.
  reopenFwAssessment(admin, fwAssessment(aid)!, "TEST correct a result");
  run("UPDATE fw_results SET artifact_ids = '[]' WHERE assessment_id = ?", aid);
  assert.match(deletionBlocked(sys, art) ?? "", /can't be deleted before 2032-11-02/, "still held after reopening and unlinking");
  assert.throws(() => deleteFwAssessment(admin, fwAssessment(aid)!), /kept until 2032-11-02/);

  // Completing again with a later status date extends the hold; the artifact stays in the retained list.
  completeFwAssessment(admin, fwAssessment(aid)!, "2026-11-20", "2026-11-21");
  assert.equal(get<{ retain_until: string }>("SELECT retain_until FROM fw_assessments WHERE id = ?", aid)!.retain_until, "2032-11-21");
  assert.match(deletionBlocked(sys, art) ?? "", /2032-11-21/);
  setStatusDate(admin, fwAssessment(aid)!, "2026-11-21");
  assert.deepEqual(JSON.parse(get<{ retained_artifacts: string }>("SELECT retained_artifacts FROM fw_assessments WHERE id = ?", aid)!.retained_artifacts), [art]);
});

test("an SP 800-171 assessment (no CMMC level) records no retention, and an in-progress one can still be deleted", async () => {
  const { fwAssessment, deleteFwAssessment } = await import("../../src/lib/frameworks.ts");
  const admin = user({ admin: true }), sys = system("TEST 171 retention");
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, created_by) VALUES (?, 'nist-171r2', 'TEST draft', ?)", sys, admin.id).lastInsertRowid);
  deleteFwAssessment(admin, fwAssessment(aid)!);
  assert.equal(fwAssessment(aid), undefined);
});
