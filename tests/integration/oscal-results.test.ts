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

test("POA&M owner: ISSO or admin names an imported-from tool, its items turn read-only, closures blocked, its imports become the record", async () => {
  const { setPoamRecordOwner, poamOwner, poamLock, assertPoamEditable, lockReason } = await import("../../src/lib/poam-owner.ts");
  const { requestClosure, decideClosure } = await import("../../src/lib/sod.ts");
  const sid = system("TEST poam owner"), isso = user(), sca = user(), issm = user();
  role(isso, sid, "ISSO"); role(sca, sid, "SCA"); role(issm, sid, "ISSM");
  applyPoam(sid, storedPoam(sid, readResultsUpload(sid, isso, "poam", "p.json", poamFile("open", "open"), "Xacta"), isso.id)!, isso, "fill", { includeClosed: false });
  const local = Number(run("INSERT INTO poam_items(system_id, weakness, severity) VALUES (?, 'Made in RAMP', 'High')", sid).lastInsertRowid);
  const [high, low] = all<{ id: number }>("SELECT id FROM poam_items WHERE system_id = ? AND ext_id IS NOT NULL ORDER BY id", sid).map((r) => r.id);
  // A closure requested while RAMP owns the POA&M, decided after ownership moves.
  const pending = requestClosure(isso, { id: high, system_id: sid, severity: "High" }, "Completed", "Fixed.");

  assert.throws(() => setPoamRecordOwner(sca, sid, "Xacta"), /ISSO/);
  assert.throws(() => setPoamRecordOwner(isso, sid, "ServiceNow"), /imported POA&M items from/);
  setPoamRecordOwner(isso, sid, "Xacta");
  assert.equal(poamOwner(sid), "Xacta");
  assert.match(poamLock(high)!, /owned by Xacta/); assert.equal(poamLock(local), null, "items made in RAMP stay editable");
  assert.throws(() => assertPoamEditable(low), /change it there and import the update/);
  assert.throws(() => requestClosure(isso, { id: low, system_id: sid, severity: "Low" }, "Completed", "x"), /owned by Xacta/);
  assert.throws(() => decideClosure(issm, pending, "approve", ""), /owned by Xacta/);
  assert.equal(lockReason(null, "Xacta"), null); assert.equal(lockReason("Xacta", "ServiceNow"), null);

  // Xacta now reports the High one closed and the Low one deviation-approved: as owner, both apply as reported.
  const imp = storedPoam(sid, readResultsUpload(sid, isso, "poam", "p2.json", poamFile("closed", "deviation-approved"), "Xacta"), isso.id)!;
  const pv = poamPreview(sid, imp, "fill");
  assert.equal(pv.owned, true); assert.ok(pv.plan.every((r) => !r.status || /Xacta owns/.test(r.route!)));
  const r = applyPoam(sid, imp, isso, "fill", { includeClosed: false });
  assert.deepEqual([r.closures, r.notApplied], [0, 0]);
  assert.equal(get<{ status: string }>("SELECT status FROM poam_items WHERE id = ?", low)!.status, "Risk Accepted");
  assert.equal(get<{ status: string }>("SELECT status FROM poam_items WHERE id = ?", high)!.status, "Completed");
  assert.match(get<{ status: string; decision_note: string }>("SELECT status, decision_note FROM poam_closures WHERE id = ?", pending)!.decision_note, /^Superseded: closed by Xacta/);
  assert.equal(count("SELECT * FROM poam_closures WHERE poam_id = ? AND status = 'Pending'", high), 0, "the moot request is withdrawn");

  setPoamRecordOwner(isso, sid, "");
  assert.equal(poamOwner(sid), null); assert.equal(poamLock(high), null, "back to RAMP: editable again");
  assert.equal(count("SELECT * FROM audit_log WHERE action = 'Set POA&M owner' AND system_id = ?", sid), 2);
});

test("GRC export through a column mapping: mapping saved per source, records keep the tool's ID, a later export updates them", async () => {
  const { readMappedUpload, storedMapped, saveMapping, savedMapping, asPoamImport, asArImport } = await import("../../src/lib/grc-mapped.ts");
  const sid = system("TEST grc mapped"), isso = user(), sca = user(); role(isso, sid, "ISSO"); role(sca, sid, "SCA");
  const csv = (status: string) => Buffer.from(`Tracking ID,Finding,Control,Risk,Status,Due\nARC-100,Weak passwords,IA-5(1),Critical,${status},12/31/2026\nARC-101,No banner,AC-8,Low,New,2027-01-15\n`);
  assert.throws(() => readMappedUpload(sid, sca, "poam", "a.csv", csv("New"), "Archer"), /ISSO/);
  assert.throws(() => readMappedUpload(sid, isso, "poam", "a.csv", csv("New"), ""), /Name the tool/);
  const id = readMappedUpload(sid, isso, "poam", "archer.csv", csv("In Progress"), "Archer");
  const imp = storedMapped(sid, id, isso.id)!;
  assert.deepEqual([imp.kind, imp.headers, imp.rows.length], ["poam", ["Tracking ID", "Finding", "Control", "Risk", "Status", "Due"], 2]);
  assert.equal(asPoamImport(sid, imp), null, "no plan until a mapping is saved");
  assert.throws(() => saveMapping(isso, sid, imp, { id: "Tracking ID" }), /Weakness/);
  saveMapping(isso, sid, imp, { id: "Tracking ID", title: "Finding", control: "Control", severity: "Risk", status: "Status", due: "Due", statusValues: "New=Open; In Progress=Ongoing; Closed=Completed", severityValues: "Critical=Very High; Low=Low", bogus: "x" });
  assert.equal(savedMapping(sid, "Archer", "poam")!.bogus, undefined, "only known keys are kept");
  const plan = asPoamImport(sid, imp)!;
  assert.deepEqual(plan.data.items.map((i) => [i.uuid, i.severity, i.status, i.control]), [["ARC-100", "Very High", "Ongoing", "ia-5.1"], ["ARC-101", "Low", "Open", "ac-8"]]);
  assert.equal(applyPoam(sid, plan, isso, "fill", { includeClosed: false }).imported, 2);
  assert.equal(storedMapped(sid, id, isso.id), null, "the upload is consumed");
  // The next export from Archer: the saved mapping applies with no remapping, and the closure is routed (Very High needs validation).
  const imp2 = storedMapped(sid, readMappedUpload(sid, isso, "poam", "archer2.csv", csv("Closed"), "Archer"), isso.id)!;
  const r = applyPoam(sid, asPoamImport(sid, imp2)!, isso, "fill", { includeClosed: false });
  assert.deepEqual([r.imported, r.closures], [0, 1]);
  assert.equal(count("SELECT * FROM poam_items WHERE system_id = ? AND ext_source = 'Archer'", sid), 2);

  // Assessment results: grouped by the Test column; JSON works too.
  for (const c of ["ac-8"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', 'ac', 'AC-8', 'TEST control', ?)", c, c), run("INSERT INTO system_controls(system_id, control_id) VALUES (?,?)", sid, c);
  const json = Buffer.from(JSON.stringify({ results: [{ ctl: "AC-8", outcome: "Fail", test: "FY27", note: "No banner" }, { ctl: "AC-8", outcome: "Pass", test: "FY27", obj: "ac-8_obj.a" }] }));
  const ai = storedMapped(sid, readMappedUpload(sid, isso, "ar", "results.json", json, "Archer"), isso.id)!;
  saveMapping(isso, sid, ai, { control: "ctl", result: "outcome", assessment: "test", finding: "note", objective: "obj", resultValues: "Pass=Satisfied; Fail=Other Than Satisfied" });
  const arImp = asArImport(sid, ai)!;
  assert.deepEqual(arImp.data.results.map((x) => [x.uuid, x.findings.length]), [["mapped:Archer:FY27", 2]]);
  assert.deepEqual(applyAr(sid, arImp, isso, "Annual"), { created: 1, updated: 0, results: 2 });
  assert.equal(get<{ ext_id: string }>("SELECT ext_id FROM assessments WHERE system_id = ?", sid)!.ext_id, "mapped:Archer:FY27");
});

test("ServiceNow pull: settings checked, password only from the environment, GET pages with display values, rows mapped like an export", async () => {
  const { savePull, pullNow, pullConfig, pullProblems } = await import("../../src/lib/grc-pull.ts");
  const { storedMapped, saveMapping, asPoamImport } = await import("../../src/lib/grc-mapped.ts");
  const sid = system("TEST servicenow pull"), isso = user(), sca = user(); role(isso, sid, "ISSO"); role(sca, sid, "SCA");
  const good = { instance: "https://example.service-now.test/", username: "ramp.reader", passwordEnv: "RMF_INTEG_TEST_SN", table: "x_irm_issue", query: "active=true^u_system=TEST", fields: "number, short_description,state,u_control,priority" };
  assert.throws(() => savePull(sca, sid, "poam", "ServiceNow", good), /ISSO/);
  assert.ok(pullProblems({ ...good, passwordEnv: "hunter2", table: "x;drop", instance: "http://x/y" }).length >= 3);
  assert.equal(savePull(isso, sid, "poam", "", good), "ServiceNow");
  const cfg = pullConfig(sid, "ServiceNow", "poam")!.config;
  assert.equal(cfg.instance, "https://example.service-now.test"); assert.equal(cfg.fields, "number,short_description,state,u_control,priority");
  assert.ok(!JSON.stringify(cfg).includes("TEST-PW"), "only the variable's name is stored");
  await assert.rejects(() => pullNow(isso, sid, "poam", "ServiceNow", async () => new Response("[]")), /RMF_INTEG_TEST_SN is not set/);

  process.env.RMF_INTEG_TEST_SN = "TEST-PW";
  const seen: { url: URL; method: string; auth: string | null }[] = [];
  const rec = (i: number) => ({ number: `ISS${String(i).padStart(5, "0")}`, short_description: `Issue ${i}`, state: i % 2 ? "Open" : "Closed", u_control: "AC-2", priority: { display_value: "2 - High", link: "https://x" } });
  const fake = async (url: string, init: RequestInit) => {
    const u = new URL(url); seen.push({ url: u, method: init.method ?? "GET", auth: new Headers(init.headers).get("authorization") });
    const off = Number(u.searchParams.get("sysparm_offset"));
    const page = off === 0 ? Array.from({ length: 1000 }, (_, i) => rec(i)) : [rec(1000), rec(1001)];
    return new Response(JSON.stringify({ result: page }), { status: 200, headers: { "x-total-count": "1002" } });
  };
  const fid = await pullNow(isso, sid, "poam", "ServiceNow", fake);
  assert.equal(seen.length, 2); assert.ok(seen.every((x) => x.method === "GET"), "read-only");
  assert.equal(seen[0].url.pathname, "/api/now/table/x_irm_issue");
  assert.deepEqual(["sysparm_limit", "sysparm_offset", "sysparm_display_value", "sysparm_exclude_reference_link", "sysparm_query", "sysparm_fields"].map((k) => seen[0].url.searchParams.get(k)), ["1000", "0", "true", "true", "active=true^u_system=TEST", "number,short_description,state,u_control,priority"]);
  assert.equal(seen[1].url.searchParams.get("sysparm_offset"), "1000");
  assert.equal(seen[0].auth, `Basic ${Buffer.from("ramp.reader:TEST-PW").toString("base64")}`);
  const imp = storedMapped(sid, fid, isso.id)!;
  assert.deepEqual([imp.kind, imp.source, imp.rows.length], ["poam", "ServiceNow", 1002]);
  assert.equal(imp.rows[0].priority, "2 - High", "a reference field reads as its display value");
  assert.equal(pullConfig(sid, "ServiceNow", "poam")!.lastCount, 1002);
  saveMapping(isso, sid, imp, { id: "number", title: "short_description", control: "u_control", status: "state", severity: "priority", statusValues: "Open=Open; Closed=Completed", severityValues: "2 - High=High" });
  const plan = asPoamImport(sid, imp)!;
  assert.equal(plan.data.items.length, 1002);
  assert.deepEqual([plan.data.items[1].uuid, plan.data.items[1].status, plan.data.items[1].severity, plan.data.items[1].control], ["ISS00001", "Open", "High", "ac-2"]);
  assert.equal(applyPoam(sid, plan, isso, "fill", { includeClosed: false }).imported, 501, "closed issues left out unless asked");
  assert.equal(count("SELECT * FROM audit_log WHERE action = 'Pulled GRC records' AND system_id = ?", sid), 1);
  delete process.env.RMF_INTEG_TEST_SN;
});

test("GRC control implementations: mapped export planned like an OSCAL SSP (fill, then overwrite), audited as a GRC import", async () => {
  const { readMappedUpload, storedMapped, saveMapping, asSspImport, kindOf, pageFor } = await import("../../src/lib/grc-mapped.ts");
  const { sspPreview, applySsp } = await import("../../src/lib/oscal-import.ts");
  const sid = system("TEST grc controls"), isso = user(); role(isso, sid, "ISSO");
  for (const c of ["ac-2", "au-2"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  run("INSERT INTO system_controls(system_id, control_id, impl_statement) VALUES (?, 'ac-2', 'Our own narrative.')", sid);
  assert.deepEqual([kindOf("ctl"), pageFor("ctl"), kindOf("x"), pageFor("ar")], ["ctl", "implement", "poam", "assess"]);
  const csv = Buffer.from("Control,Status,Narrative,Owner\nAC-2,In Place,Archer narrative.,ISSO\nAU-2,Planned,Logging plan.,SA\n");
  const imp = storedMapped(sid, readMappedUpload(sid, isso, "ctl", "controls.csv", csv, "Archer"), isso.id)!;
  assert.equal(imp.kind, "ctl"); assert.equal(asSspImport(sid, imp), null);
  saveMapping(isso, sid, imp, { control: "Control", status: "Status", statement: "Narrative", responsible: "Owner", statusValues: "In Place=Implemented; Planned=Planned" });
  const ssp = asSspImport(sid, imp)!;
  const fill = sspPreview(sid, ssp, "fill").plan;
  assert.deepEqual(fill.map((r) => [r.id, r.action]), [["ac-2", "Update"], ["au-2", "Add"]]);
  assert.ok(!fill[0].changes.some((c) => c.field === "impl_statement"), "fill keeps our own narrative");
  assert.ok(sspPreview(sid, ssp, "overwrite").plan[0].changes.some((c) => c.field === "impl_statement" && c.to === "Archer narrative."));
  const r = applySsp(sid, ssp, isso, "fill", { addControls: true, profile: false, auditAction: "Imported GRC control implementations", source: "Archer" });
  assert.deepEqual([r.updated, r.added], [1, 1]);
  assert.equal(get<{ impl_status: string }>("SELECT impl_status FROM system_controls WHERE system_id = ? AND control_id = 'ac-2'", sid)!.impl_status, "Implemented");
  assert.equal(count("SELECT * FROM audit_log WHERE action = 'Imported GRC control implementations' AND system_id = ?", sid), 1);
});

test("OSCAL exports keep NIST's constraints: role-ids defined, no empty POA&M or results, include-all scope; RAMP to RAMP round trip", async () => {
  const { oscalSsp, oscalPoam, oscalAssessmentResults, oscalEmpty } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const a = system("TEST oscal export A"), b = system("TEST oscal export B"), isso = user(); role(isso, b, "ISSO");
  const ssp = oscalSsp(getSystem(a)!)["system-security-plan"];
  const roleIds = new Set((ssp.metadata.roles ?? []).map((r: { id: string }) => r.id));
  for (const u of ssp["system-implementation"].users as { "role-ids"?: string[] }[]) for (const r of u["role-ids"] ?? []) assert.ok(roleIds.has(r), `role-id ${r} is defined in metadata`);
  assert.ok(ssp["system-implementation"].users.length >= 1, "OSCAL requires a user");
  assert.match(oscalEmpty(getSystem(a)!, "poam")!, /requires at least one/); assert.match(oscalEmpty(getSystem(a)!, "ar")!, /requires at least one result/);
  assert.match(oscalEmpty(getSystem(a)!, "ssp")!, /requires at least one implemented requirement/, "no controls selected: no SSP (NIST's schema)");

  run("INSERT INTO assessments(system_id, name, control_ids) VALUES (?, 'Whole system', '[]')", a);
  assert.deepEqual(oscalAssessmentResults(getSystem(a)!)["assessment-results"].results[0]["reviewed-controls"]["control-selections"], [{ "include-all": {} }]);
  const pid = Number(run("INSERT INTO poam_items(system_id, weakness, description, severity, status, scheduled_completion, remediation_plan) VALUES (?, 'Stale accounts', 'Three unused accounts.', 'High', 'Ongoing', '2027-02-01', 'Disable them')", a).lastInsertRowid);
  run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?, 'Review list', '2027-01-15')", pid);
  assert.equal(oscalEmpty(getSystem(a)!, "poam"), null);

  // Exported from A, imported into B (another RAMP): imported with severity, status, due date, plan and milestone.
  const file = Buffer.from(JSON.stringify(oscalPoam(getSystem(a)!)));
  const imp = storedPoam(b, readResultsUpload(b, isso, "poam", "a-poam.json", file, "RAMP A"), isso.id)!;
  assert.deepEqual(poamPreview(b, imp, "fill").plan.map((r) => r.action), ["Import"]);
  applyPoam(b, imp, isso, "fill", { includeClosed: false });
  const it = get<{ id: number; weakness: string; severity: string; status: string; scheduled_completion: string; remediation_plan: string }>("SELECT * FROM poam_items WHERE system_id = ?", b)!;
  assert.deepEqual([it.weakness, it.severity, it.status, it.scheduled_completion, it.remediation_plan], ["Stale accounts", "High", "Ongoing", "2027-02-01", "Disable them"]);
  assert.equal(count("SELECT * FROM poam_milestones WHERE poam_id = ?", it.id), 1);
  // Imported back into A, the same file is recognized as A's own export.
  const back = storedPoam(a, readResultsUpload(a, user({ admin: true }), "poam", "self.json", file, "RAMP A"), (get<{ id: number }>("SELECT MAX(id) id FROM users")!).id);
  assert.deepEqual(back && poamPreview(a, back, "fill").plan.map((r) => r.action), ["Own"]);
});

test("OSCAL POA&M import: lowering a severity out of the closure scope needs the ISSM or AO, as in the editor", () => {
  const sid = system("TEST oscal downgrade"), isso = user(), issm = user();
  role(isso, sid, "ISSO"); role(issm, sid, "ISSO"); role(issm, sid, "ISSM");
  applyPoam(sid, storedPoam(sid, readResultsUpload(sid, isso, "poam", "p.json", poamFile("open", "open"), "Xacta"), isso.id)!, isso, "fill", { includeClosed: false });
  const lowered = Buffer.from(poamFile("open", "open").toString().replace('"value":"High"', '"value":"Low"'));
  const sev = () => get<{ severity: string }>("SELECT severity FROM poam_items WHERE system_id = ? AND ext_id = 'grc-item-1'", sid)!.severity;

  const r = applyPoam(sid, storedPoam(sid, readResultsUpload(sid, isso, "poam", "low.json", lowered, "Xacta"), isso.id)!, isso, "overwrite", { includeClosed: false });
  assert.equal(r.severityKept, 1);
  assert.equal(sev(), "High", "the ISSO's file can't lower a High item");

  const r2 = applyPoam(sid, storedPoam(sid, readResultsUpload(sid, issm, "poam", "low2.json", lowered, "Xacta"), issm.id)!, issm, "overwrite", { includeClosed: false });
  assert.equal(r2.severityKept, 0);
  assert.equal(sev(), "Low");
});
