// RAMP's OSCAL exports validated against NIST's published OSCAL 1.1.2 JSON schemas (usnistgov/OSCAL release v1.1.2:
// oscal_ssp_schema.json, oscal_poam_schema.json, oscal_assessment-results_schema.json, in tests/fixtures/oscal-1.1.2)
// with Ajv. GRC tools import these files, so an invalid one would fail on their side.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { run } from "../../src/lib/db.ts";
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
