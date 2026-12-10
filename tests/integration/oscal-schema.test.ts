// RAMP's OSCAL exports validated against NIST's published OSCAL 1.1.2 JSON schemas (usnistgov/OSCAL release v1.1.2:
// oscal_ssp_schema.json, oscal_poam_schema.json, oscal_assessment-results_schema.json, in tests/fixtures/oscal-1.1.2)
// with Ajv. GRC tools import these files, so an invalid one would fail on their side.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { run, get, all } from "../../src/lib/db.ts";
import { syncInfoTypes } from "../../src/lib/info-types.ts";
import { user, system, role } from "./fixtures.ts";

const require = createRequire(import.meta.url);
const Ajv = require("ajv").default ?? require("ajv");
const addFormats = require("ajv-formats").default ?? require("ajv-formats");
const dir = path.join(import.meta.dirname, "..", "fixtures", "oscal-1.1.2");
const schema = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));

function validator(file: string) {
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  return ajv.compile(schema(file));
}
const why = (v: { errors?: { instancePath: string; message?: string; params?: unknown }[] | null }) => (v.errors ?? []).slice(0, 8).map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`).join("\n");

/** SP 800-60 types (one with confidentiality raised and a rationale) and a custom type on a system. */
function infoTypes(sid: number) {
  syncInfoTypes();
  const id = (code: string) => get<{ id: number }>("SELECT id FROM info_types WHERE code = ? AND retired = 0 AND source IS NOT NULL", code)!.id;
  run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail, justification) VALUES (?,?,?,?,?,?)", sid, id("C.3.5.8"), "High", "Moderate", "Low", "Logs hold sensitive mission data.");
  run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail, justification) VALUES (?,?,?,?,?,?)", sid, id("C.2.1.1"), "Low", "Low", "Low", "No change needed.");
  const custom = Number(run("INSERT INTO info_types(code, name, category, conf, integ, avail, custom) VALUES ('ORG.1', 'Mission planning', 'Organization-defined', 'Moderate', 'Moderate', 'Moderate', 1)").lastInsertRowid);
  run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail) VALUES (?,?,?,?,?)", sid, custom, "Moderate", "Moderate", "Moderate");
}

/** A system with roles, controls, POA&M items and assessments, and one with nothing at all. */
function systems() {
  const full = system("TEST oscal schema full"), bare = system("TEST oscal schema bare");
  const isso = user(), so = user(); role(isso, full, "ISSO"); role(so, full, "SO");
  for (const c of ["ac-2", "ac-2.1", "au-2"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement, responsible_role, control_type, param_values) VALUES (?, 'ac-2', 'Implemented', 'Accounts are reviewed monthly.', 'ISSO', 'System-Specific', '{\"ac-02_odp.01\":\"monthly\"}')", full);
  run("INSERT INTO system_controls(system_id, control_id, impl_status, control_type) VALUES (?, 'ac-2.1', 'Planned', 'Hybrid')", full);
  run("INSERT INTO system_controls(system_id, control_id, impl_status, control_type) VALUES (?, 'au-2', 'Not Applicable', 'Common')", full);
  run("INSERT INTO components(system_id, name, kind, vendor, version) VALUES (?, 'Web server', 'Software', 'Example', '2.4')", full);
  const p = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, severity, likelihood, impact, status, scheduled_completion, remediation_plan, risk_acceptance) VALUES (?, 'ac-2', 'Stale accounts', 'Three unused accounts.', 'High', 'Moderate', 'High', 'Ongoing', '2027-02-01', 'Disable them', '')", full).lastInsertRowid);
  run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?, 'Review list', '2027-01-15')", p);
  run("INSERT INTO poam_items(system_id, weakness, severity, status, risk_acceptance) VALUES (?, 'Legacy cipher', 'Low', 'Risk Accepted', 'AO accepted until refresh.')", full);
  const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, start_date, end_date, control_ids) VALUES (?, 'Annual 2027', 'Annual', 'Complete', '2026-11-01', '2026-11-20', '[\"ac-2\",\"au-2\"]')", full).lastInsertRowid);
  run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding) VALUES (?, 'ac-2', '', 'Satisfied', 'Examine, Interview', 'Reviewed list.', '')", a);
  run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding) VALUES (?, 'ac-2', 'ac-2_obj.a-1', 'Other Than Satisfied', 'Test', '', 'Types not defined.')", a);
  run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding) VALUES (?, 'au-2', '', 'Not Applicable', '', '', '')", a);
  run("INSERT INTO assessments(system_id, name, control_ids) VALUES (?, 'Whole system', '[]')", full);
  // Facilities become metadata locations: one with an address, one planned without, and a retired one left out.
  run("INSERT INTO facilities(system_id, name, location, kind, status, approved_level) VALUES (?, 'Bldg 12, Room 104', '100 Main St, Springfield', 'SCIF', 'In use', 'Secret')", full);
  run("INSERT INTO facilities(system_id, name, kind, status) VALUES (?, 'Alternate site', 'Data center', 'Planned')", full);
  run("INSERT INTO facilities(system_id, name, status) VALUES (?, 'Old room', 'Retired')", full);
  infoTypes(full);
  return { full, bare };
}

test("OSCAL exports validate against NIST's OSCAL 1.1.2 JSON schemas", async () => {
  const { oscalSsp, oscalPoam, oscalAssessmentResults, oscalEmpty } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { full, bare } = systems();
  const ssp = validator("oscal_ssp_schema.json"), poam = validator("oscal_poam_schema.json"), ar = validator("oscal_assessment-results_schema.json");
  for (const id of [full, bare]) {
    const s = getSystem(id)!;
    if (!oscalEmpty(s, "ssp")) assert.ok(ssp(oscalSsp(s)), `SSP of ${s.name}:\n${why(ssp)}`);
    if (id === full) assert.equal(((oscalSsp(s) as any)["system-security-plan"].metadata.locations ?? []).length, 2, "facilities in use or planned are locations");
    if (!oscalEmpty(s, "poam")) assert.ok(poam(oscalPoam(s)), `POA&M of ${s.name}:\n${why(poam)}`);
    if (!oscalEmpty(s, "ar")) assert.ok(ar(oscalAssessmentResults(s)), `Assessment results of ${s.name}:\n${why(ar)}`);
  }
  // The schemas do reject what oscalEmpty guards against, so the guard is needed.
  assert.equal(ssp(oscalSsp(getSystem(bare)!)), false, "an SSP without an implemented requirement is invalid");
  assert.equal(poam(oscalPoam(getSystem(bare)!)), false, "an empty POA&M is invalid");
  assert.equal(ar(oscalAssessmentResults(getSystem(bare)!)), false, "assessment results without a result are invalid");
});

test("likelihood and impact round-trip through RAMP's OSCAL POA&M as NIST facets", async () => {
  const { oscalPoam } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { parsePoam } = await import("../../src/lib/oscal-results-import-core.ts");
  const sid = system("TEST oscal facets");
  run("INSERT INTO poam_items(system_id, weakness, severity, likelihood, impact, status) VALUES (?, 'Weak TLS', 'Moderate', 'Low', 'Very High', 'Open')", sid);
  run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'No ratings', 'Low', 'Open')", sid);
  const items = parsePoam(oscalPoam(getSystem(sid)!)).items;
  assert.deepEqual(items.map((i) => [i.title, i.severity, i.likelihood, i.impact]), [["Weak TLS", "Moderate", "Low", "Very High"], ["No ratings", "Low", null, null]]);
});

test("information types round-trip through RAMP's OSCAL SSP: SP 800-60 codes only for SP 800-60 types, adjustments justified", async () => {
  const { oscalSsp } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { parseSsp } = await import("../../src/lib/oscal-import-core.ts");
  const { profileFills, applySsp } = await import("../../src/lib/oscal-import.ts");
  const from = system("TEST info types out"), to = system("TEST info types in"), u = user({ admin: true });
  infoTypes(from);
  const doc = oscalSsp(getSystem(from)!) as { "system-security-plan": { "system-characteristics": { "system-information": { "information-types": Record<string, any>[] } } } };
  const its = doc["system-security-plan"]["system-characteristics"]["system-information"]["information-types"];
  const byTitle = new Map(its.map((t) => [t.title, t]));
  assert.deepEqual(byTitle.get("System and Network Monitoring")!.categorizations, [{ system: "https://doi.org/10.6028/NIST.SP.800-60v2r1", "information-type-ids": ["C.3.5.8"] }]);
  assert.deepEqual(byTitle.get("System and Network Monitoring")!["confidentiality-impact"], { base: "fips-199-moderate", selected: "fips-199-high", "adjustment-justification": "Logs hold sensitive mission data." });
  assert.equal(byTitle.get("System and Network Monitoring")!["integrity-impact"]["adjustment-justification"], undefined, "only a changed level is justified");
  assert.equal(byTitle.get("Mission planning")!.categorizations, undefined, "a custom type gets no SP 800-60 identifier");
  assert.match(byTitle.get("Corrective Action")!.description, /No change needed/);

  const parsed = parseSsp(doc);
  assert.deepEqual(parsed.infoTypes!.map((t) => [t.code, t.conf, t.integ, t.avail]).sort(), [[null, "Moderate", "Moderate", "Moderate"], ["C.2.1.1", "Low", "Low", "Low"], ["C.3.5.8", "High", "Moderate", "Low"]].sort());
  const fill = profileFills(to, parsed).find((f) => f.field === "info-types")!;
  assert.match(fill.label, /2 from SP 800-60; 1 without an SP 800-60 code skipped/);
  applySsp(to, { id: 0, filename: "ssp.json", sha256: "x", data: parsed }, u, "fill", { addControls: false, profile: true });
  const got = all<{ code: string; conf: string; justification: string }>("SELECT t.code, s.conf, s.justification FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ? ORDER BY t.code", to).map((r) => [r.code, r.conf, r.justification]);
  assert.deepEqual(got, [["C.2.1.1", "Low", ""], ["C.3.5.8", "High", "Logs hold sensitive mission data. (from ssp.json)"]]);
  assert.equal(profileFills(to, parsed).some((f) => f.field === "info-types"), false, "a system that has information types isn't filled again");
});

test("SSP import-profile: a CNSSI or FedRAMP baseline is named in remarks, NIST's profile still referenced; valid either way", async () => {
  const { oscalSsp } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const ssp = validator("oscal_ssp_schema.json");
  const sid = system("TEST oscal profile remarks");
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('ac-2', 'rev5', 'ac', 'AC-2', 'TEST control', 'ac-2')");
  run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement) VALUES (?, 'ac-2', 'Implemented', 'Reviewed.')", sid);
  run("UPDATE systems SET conf = 'High', integ = 'Moderate', avail = 'Low', baseline = 'cnssi-cia' WHERE id = ?", sid);
  let doc = oscalSsp(getSystem(sid)!) as any;
  assert.ok(ssp(doc), why(ssp));
  let ip = doc["system-security-plan"]["import-profile"];
  assert.match(ip.href, /NIST_SP-800-53_rev5_HIGH-baseline_profile\.json$/);
  assert.match(ip.remarks, /CNSSI 1253 by C\/I\/A.*CNSSI 1253 Appendix D \(2022\), not NIST's high baseline profile/);
  run("UPDATE systems SET baseline = 'fedramp-li-saas' WHERE id = ?", sid);
  doc = oscalSsp(getSystem(sid)!) as any;
  assert.ok(ssp(doc), why(ssp));
  ip = doc["system-security-plan"]["import-profile"];
  assert.match(ip.href, /rev5_LOW-baseline_profile/);
  assert.match(ip.remarks, /FedRAMP's legacy Rev\. 5 baseline workbook, not NIST's low baseline profile/);
  run("UPDATE systems SET baseline = 'nist-moderate' WHERE id = ?", sid);
  assert.equal(((oscalSsp(getSystem(sid)!) as any)["system-security-plan"]["import-profile"]).remarks, undefined);
});

test("SSP responsible parties and users leave out disabled accounts", async () => {
  const { oscalSsp } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const sid = system("TEST disabled parties"), issm = user(), gone = user();
  role(issm, sid, "ISSM"); role(gone, sid, "AO");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  const doc = (oscalSsp(getSystem(sid)!) as any)["system-security-plan"];
  const names = doc.metadata.parties.map((p: { name: string }) => p.name);
  assert.ok(names.includes(issm.display_name));
  assert.ok(!names.includes(gone.display_name));
  assert.deepEqual(doc.metadata["responsible-parties"].map((r: { "role-id": string }) => r["role-id"]), ["issm"]);
  assert.deepEqual(doc["system-implementation"].users.map((u: { "role-ids": string[] }) => u["role-ids"][0]), ["issm"]);
});

test("the published SP 800-171 plan lists only active role holders", async () => {
  const { buildSnapshot } = await import("../../src/lib/ssp171.ts");
  const sid = system("TEST 171 disabled roles"), issm = user(), gone = user();
  role(issm, sid, "ISSM"); role(gone, sid, "AO");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  const snap = buildSnapshot(sid, "r2", { title: "TEST", version: "1", published_on: "2026-12-01", approved_by: "TEST" });
  assert.deepEqual(snap.roles.map((r) => r.name), [issm.display_name]);
});
