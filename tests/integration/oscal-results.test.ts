// OSCAL POA&M and assessment results imports through the database: who may apply, closure routing, re-import updates,
// and assessments left In Progress (docs/GRC-SYNC-DESIGN.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, all, run } from "../../src/lib/db.ts";
import { readResultsUpload, storedPoam, storedAr, poamPreview, applyPoam, arPreview, applyAr } from "../../src/lib/oscal-results-import.ts";
import { uuidFor } from "../../src/lib/oscal.ts";
import { user, system, role, count } from "./fixtures.ts";

const poamFile = (status1: string, status2: string) => Buffer.from(JSON.stringify({ "plan-of-action-and-milestones": {
  uuid: "00000000-0000-4000-8000-000000000001", metadata: { title: "GRC export", "oscal-version": "1.1.2" },
  risks: [
    { uuid: "rk1", title: "Weak passwords", description: "d", statement: "s", status: status1, props: [{ name: "severity", value: "High" }, { name: "control-id", value: "ia-5" }],
      remediations: [{ uuid: "rm", lifecycle: "planned", title: "Plan", description: "Enforce complexity", tasks: [{ uuid: "t", type: "milestone", title: "GPO", timing: { "on-date": { date: "2026-12-15T00:00:00Z" } } }] }] },
    { uuid: "rk2", title: "Banner missing", description: "d", statement: "s", status: status2, props: [{ name: "severity", value: "Low" }, { name: "control-id", value: "ac-8" }] },
  ],
  "poam-items": [
    { uuid: "grc-item-1", title: "Weak passwords", description: "Short passwords allowed.", "related-risks": [{ "risk-uuid": "rk1" }] },
    { uuid: "grc-item-2", title: "Banner missing", description: "No logon banner.", "related-risks": [{ "risk-uuid": "rk2" }] },
  ] } }));

test("OSCAL POA&M import: ISSO or admin only, items keep the GRC UUID, a re-import updates them, closures routed by severity", () => {
  const sid = system("TEST oscal poam"), isso = user(), other = user(), admin = user({ admin: true });
  role(isso, sid, "ISSO"); role(other, sid, "SCA");
  assert.throws(() => readResultsUpload(sid, other, "poam", "x.json", poamFile("open", "open"), "Xacta"), /ISSO/);
  const id = readResultsUpload(sid, isso, "poam", "poam.json", poamFile("open", "open"), "Xacta");
  const imp = storedPoam(sid, id, isso.id)!;
  assert.equal(imp.source, "Xacta");
  assert.deepEqual(poamPreview(sid, imp, "fill").plan.map((r) => r.action), ["Import", "Import"]);
  const r1 = applyPoam(sid, imp, isso, "fill", { includeClosed: false });
  assert.equal(r1.imported, 2);
  const items = all<{ id: number; ext_id: string; ext_source: string; severity: string; status: string; control_id: string }>("SELECT * FROM poam_items WHERE system_id = ? ORDER BY id", sid);
  assert.deepEqual(items.map((i) => [i.ext_id, i.ext_source, i.severity, i.status, i.control_id]), [["grc-item-1", "Xacta", "High", "Open", "ia-5"], ["grc-item-2", "Xacta", "Low", "Open", "ac-8"]]);
  assert.equal(count("SELECT * FROM poam_milestones WHERE poam_id = ?", items[0].id), 1);
  assert.equal(storedPoam(sid, id, isso.id), null, "the upload is consumed");

  // The GRC tool now reports both closed: the High one needs validation (the default), the Low one closes directly.
  const id2 = readResultsUpload(sid, admin, "poam", "poam2.json", poamFile("closed", "closed"), "Xacta");
  const imp2 = storedPoam(sid, id2, admin.id)!;
  const pv = poamPreview(sid, imp2, "fill").plan;
  assert.deepEqual(pv.map((r) => [r.action, r.route]), [["Update", "closure request for validation"], ["Update", "applied"]]);
  const r2 = applyPoam(sid, imp2, admin, "fill", { includeClosed: false });
  assert.deepEqual([r2.imported, r2.closures, r2.statusSet], [0, 1, 1]);
  assert.equal(get<{ status: string }>("SELECT status FROM poam_items WHERE id = ?", items[0].id)!.status, "Open", "a High closure waits for validation");
  assert.equal(count("SELECT * FROM poam_closures WHERE poam_id = ? AND status = 'Pending'", items[0].id), 1);
  assert.equal(get<{ status: string }>("SELECT status FROM poam_items WHERE id = ?", items[1].id)!.status, "Completed");
  assert.equal(count("SELECT * FROM poam_items WHERE system_id = ?", sid), 2, "no duplicates");
  assert.equal(count("SELECT * FROM audit_log WHERE action = 'Imported OSCAL POA&M' AND system_id = ?", sid), 2);
});

test("OSCAL POA&M import: RAMP's own export is recognized, closed new items left out unless asked", () => {
  const sid = system("TEST oscal own"), isso = user(); role(isso, sid, "ISSO");
  const pid = Number(run("INSERT INTO poam_items(system_id, weakness, severity) VALUES (?, 'Mine', 'Low')", sid).lastInsertRowid);
  const doc = Buffer.from(JSON.stringify({ "plan-of-action-and-milestones": { metadata: { title: "t" }, risks: [{ uuid: "r", title: "Mine", status: "open" }, { uuid: "r2", title: "Old", status: "closed" }], "poam-items": [
    { uuid: uuidFor("poam-item", pid), title: "Mine", props: [{ name: "POAM-ID", ns: "https://fedramp.gov/ns/oscal", value: String(pid) }], "related-risks": [{ "risk-uuid": "r" }] },
    { uuid: "closed-1", title: "Old", "related-risks": [{ "risk-uuid": "r2" }] }] } }));
  const imp = storedPoam(sid, readResultsUpload(sid, isso, "poam", "own.json", doc, ""), isso.id)!;
  const pv = poamPreview(sid, imp, "fill");
  assert.deepEqual(pv.plan.map((r) => r.action), ["Own", "Import"]); assert.equal(pv.closedNew, 1);
  assert.equal(applyPoam(sid, imp, isso, "fill", { includeClosed: false }).skippedClosed, 1);
  assert.equal(count("SELECT * FROM poam_items WHERE system_id = ?", sid), 1);
});

test("OSCAL assessment results import: one In Progress assessment, results per objective, selected controls only, re-import updates", () => {
  const sid = system("TEST oscal ar"), isso = user(); role(isso, sid, "ISSO");
  // The test database has no catalog: add the two controls this test selects.
  for (const c of ["ac-2", "au-2"]) { run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, ?, ?)", c, c.slice(0, 2), c.toUpperCase(), "TEST control", c); run("INSERT INTO system_controls(system_id, control_id) VALUES (?,?)", sid, c); }
  const ar = (state: string) => Buffer.from(JSON.stringify({ "assessment-results": { metadata: { title: "GRC AR" }, results: [{ uuid: "grc-res-1", title: "Annual 2027", start: "2026-11-01T00:00:00Z", findings: [
    { uuid: "f1", title: "AC-2", description: "ok", target: { type: "objective-id", "target-id": "ac-2_obj", status: { state: "satisfied" } } },
    { uuid: "f2", title: "AC-2 a", description: "Types not defined.", target: { type: "objective-id", "target-id": "ac-2_obj.a-1", status: { state } } },
    { uuid: "f3", title: "PE-3", description: "x", target: { type: "objective-id", "target-id": "pe-3_obj", status: { state: "not-satisfied" } } }] }] } }));
  const imp = storedAr(sid, readResultsUpload(sid, isso, "ar", "ar.json", ar("not-satisfied"), "ServiceNow"), isso.id)!;
  assert.deepEqual(arPreview(sid, imp).map((r) => [r.action, r.inScope, r.outOfScope]), [["Create", 2, ["pe-3"]]]);
  assert.deepEqual(applyAr(sid, imp, isso, "Annual"), { created: 1, updated: 0, results: 2 });
  const a = get<{ id: number; status: string; kind: string; ext_id: string; control_ids: string }>("SELECT * FROM assessments WHERE system_id = ?", sid)!;
  assert.deepEqual([a.status, a.kind, a.ext_id, JSON.parse(a.control_ids)], ["In Progress", "Annual", "grc-res-1", ["ac-2"]]);
  assert.deepEqual(all<{ objective_id: string; result: string }>("SELECT objective_id, result FROM assessment_results WHERE assessment_id = ? ORDER BY objective_id", a.id).map((r) => [r.objective_id, r.result]), [["", "Satisfied"], ["ac-2_obj.a-1", "Other Than Satisfied"]]);
  assert.equal(get<{ assess_status: string }>("SELECT assess_status FROM system_controls WHERE system_id = ? AND control_id = 'ac-2'", sid)!.assess_status, "Not Assessed", "control status waits for Complete");
  const imp2 = storedAr(sid, readResultsUpload(sid, isso, "ar", "ar2.json", ar("satisfied"), "ServiceNow"), isso.id)!;
  assert.deepEqual(applyAr(sid, imp2, isso, "Annual"), { created: 0, updated: 1, results: 2 });
  assert.equal(get<{ result: string }>("SELECT result FROM assessment_results WHERE assessment_id = ? AND objective_id = 'ac-2_obj.a-1'", a.id)!.result, "Satisfied");
  run("UPDATE assessments SET status = 'Complete' WHERE id = ?", a.id);
  const imp3 = storedAr(sid, readResultsUpload(sid, isso, "ar", "ar3.json", ar("not-satisfied"), "ServiceNow"), isso.id)!;
  assert.equal(arPreview(sid, imp3)[0].action, "Skip");
});
