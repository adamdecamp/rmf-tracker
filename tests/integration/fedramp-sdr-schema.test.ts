// RAMP's FedRAMP Security Decision Record export validated against FedRAMP's draft SDR schema (FedRAMP/schemas,
// 2026-06-24; tests/fixtures/fedramp-schemas-2026-06-24, checked against their recorded hashes) with Ajv (JSON Schema 2020-12).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

const require = createRequire(import.meta.url);
const dir = path.join(import.meta.dirname, "..", "fixtures", "fedramp-schemas-2026-06-24");
const read = (f: string) => fs.readFileSync(path.join(dir, f));
const HASH: Record<string, string> = {
  "fedramp-security-decision-record-schema-2026-06-24.json": "94580404e8d4276ee3ced2a3c39cce5cc6565df6ae38a91f60f26cb96d833188",
  "fedramp-common-definitions-schema-2026-06-24.json": "b12a8d8bc2b7443c24114f4639ed49c9d3348c50b96519539a39cf3f76062c54",
};

function validator() {
  for (const [f, h] of Object.entries(HASH)) assert.equal(crypto.createHash("sha256").update(read(f)).digest("hex"), h, f);
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  return ajv.compile(JSON.parse(read("fedramp-security-decision-record-schema-2026-06-24.json").toString("utf8")));
}
const why = (v: { errors?: unknown[] | null }) => JSON.stringify((v.errors ?? []).slice(0, 5));

test("Security Decision Record export validates against FedRAMP's SDR schema, Rev5 and 20x; without the overview URI it doesn't", async () => {
  const { sdrFor, saveFrResponse } = await import("../../src/lib/fedramp26.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const v = validator();
  const sid = system("TEST sdr schema"), u = user(); role(u, sid, "ISSO");
  for (const c of ["ac-2", "pe-3", "cp-9"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement, param_values) VALUES (?, 'ac-2', 'Implemented', 'Reviewed monthly.', '{\"ac-02_odp.01\":\"monthly\"}')", sid);
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'pe-3', 'Not Applicable'), (?, 'cp-9', 'Planned')", sid, sid);
  run("INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, service, purpose) VALUES (?, 443, 443, 'TCP', 'HTTPS', 'Web'), (?, 8000, 8010, 'UDP', '', '')", sid, sid);
  const answer = () => {
    saveFrResponse(u, sid, { kind: "FRR", item_id: "VDR-CSO-DET", stance: "Followed", explanation: "Weekly scans.", cycle: "", verified_by: "ISSM", verified_on: "2026-12-01" });
    saveFrResponse(u, sid, { kind: "KSI", item_id: "KSI-CED-RAT", stance: "Not demonstrated", explanation: "No review yet; risk: stale training.", cycle: "", verified_by: "", verified_on: null });
  };
  for (const type of ["Rev5", "20x"]) {
    saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: type, fr_path: "Program", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
    answer();
    const r = sdrFor(sid, "Test User")!;
    assert.ok(v(r.sdr), `${type}: ${why(v)}`);
    assert.equal(r.sdr.fedRampRequirements.length, 1);
    assert.equal("keySecurityIndicators" in r.sdr, type === "20x");
    assert.equal("securityControls" in r.sdr, type === "Rev5");
  }
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Program", fr_class: "C" });
  const r = sdrFor(sid, "Test User")!;
  assert.equal(r.gaps.uri, false);
  assert.equal(v(r.sdr), false, "the schema requires the Certification Package Overview URI");
});

test("Significant Change Notification export validates against FedRAMP's SCN schema; without the overview URI it doesn't", async () => {
  const { createChange, analyzeChange, saveScn, scnFor } = await import("../../src/lib/changes.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { EMPTY_SCN } = await import("../../src/lib/fedramp-scn-core.ts");
  const F = "fedramp-significant-change-notifications-schema-2026-06-24.json";
  assert.equal(crypto.createHash("sha256").update(read(F)).digest("hex"), "fa8b6ad150b752320a08641b962a9d4ed1162c8fe31bd5835fccc12243faee37");
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  const v = ajv.compile(JSON.parse(read(F).toString("utf8")));
  const sid = system("TEST scn schema"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  const full = createChange(u, sid, { title: "Add a region", description: "Second region", emergency: false });
  analyzeChange(u, sid, full, { security_impact: "Moderate", analysis: "New boundary segment; SC-7 and CP-7 affected.", affected_controls: "SC-7, CP-7(1)", reauth_required: false });
  saveScn(u, sid, full, { ...EMPTY_SCN, type: "Transformative", explanation: "New infrastructure.", reason: "Capacity", customerImpact: "None", relatedVulnerability: "CVE-2026-0001",
    assessor: "Example 3PAO", plan: "Phased rollout", plannedStart: "2099-06-01", plannedCompletion: "2099-07-01", newRisks: "None", approver: "CISO" });
  const min = createChange(u, sid, { title: "Patch a library", description: "", emergency: false });
  saveScn(u, sid, min, { ...EMPTY_SCN, type: "Adaptive", explanation: "Small, well understood." });
  for (const id of [full, min]) { const j = scnFor(sid, id)!.json!; assert.ok(v(j), `change ${id}: ${why(v)}`); }
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C" });
  assert.equal(v(scnFor(sid, min)!.json!), false, "the schema requires the Certification Package Overview URI");
});

test("Incident Reports (Initial, Ongoing, Final) validate against FedRAMP's incident report schema; a Final one needs the resolution", async () => {
  const { createIncident, saveIec, iecReportFor } = await import("../../src/lib/incidents.ts");
  const { buildIecReport, EMPTY_IEC } = await import("../../src/lib/fedramp-iec-core.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const F = "fedramp-incident-report-schema-2026-06-24.json";
  assert.equal(crypto.createHash("sha256").update(read(F)).digest("hex"), "d11a78cba248c1fd32005fe369d09f495bfd101218056924239b6d9ac2c9bc40");
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  const v = ajv.compile(JSON.parse(read(F).toString("utf8")));
  const sid = system("TEST iec schema"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  const iid = createIncident(u, sid, { title: "Credential stuffing", category: 1, impact: "Moderate", pii: false, detected_at: "2026-11-30T14:02:00.000Z", description: "Login abuse", affected: "", affected_controls: "" });
  const f = { reportable: "yes" as const, evaluatedAt: "2026-11-30T15:00:00.000Z", evaluation: "Customer data at risk", pain: 4, painNotes: "Two agencies", coordinator: "IR lead, ir@example.com",
    startedAt: "2026-11-30T13:00:00.000Z", detectionSource: "SIEM", functionalImpact: "Confidentiality of account data", recoveryPlan: "Reset credentials", agencies: ["Agency A", "Agency B"],
    observedActivity: "Automated logins", iocs: ["203.0.113.7"], cves: ["CVE-2026-12345"], responseActivities: "Blocked addresses", resolvedAt: null };
  saveIec(u, sid, iid, f);
  saveIec(u, sid, iid, { ...f, pain: 3 });
  for (const t of ["Initial", "Ongoing"] as const) { const r = iecReportFor(sid, iid, t)!.report!; assert.ok(v(r), `${t}: ${why(v)}`); }
  saveIec(u, sid, iid, { ...f, pain: 3, resolvedAt: "2026-12-01T08:00:00.000Z" });
  assert.ok(v(iecReportFor(sid, iid, "Final")!.report!), `Final: ${why(v)}`);
  const minimal = buildIecReport("Initial", { id: 1, title: "T", description: "", detected_at: "2026-11-30 14:02:00", root_cause: "", closed_at: null, events: [] },
    { ...EMPTY_IEC, reportable: "yes", evaluation: "x", painHistory: [], agencies: [], iocs: [], cves: [], sent: [] }, "https://example.com/cpo.json");
  assert.ok(v(minimal), `minimal: ${why(v)}`);
  const noResolution: Record<string, unknown> = { ...iecReportFor(sid, iid, "Final")!.report! };
  delete noResolution.resolvedAt;
  assert.equal(v(noResolution), false, "the schema requires resolvedAt on a Final report");
});

test("Ongoing Certification Report validates against FedRAMP's OCR schema, with and without anything to report", async () => {
  const { createOcr, saveOcr, ocrFor } = await import("../../src/lib/fedramp-ocr.ts");
  const { createChange, saveScn, implementChange } = await import("../../src/lib/changes.ts");
  const { createIncident, saveIec } = await import("../../src/lib/incidents.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { EMPTY_SCN } = await import("../../src/lib/fedramp-scn-core.ts");
  const F = "fedramp-ongoing-certification-report-schema-2026-06-24.json";
  assert.equal(crypto.createHash("sha256").update(read(F)).digest("hex"), "fe5af00f292e177333a203da5058b44e31a9f7c7d4932b43415078ff9ad406ac");
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  const v = ajv.compile(JSON.parse(read(F).toString("utf8")));
  const sid = system("TEST ocr schema"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  const today = new Date().toISOString().slice(0, 10);
  const empty = createOcr(u, sid, today);
  assert.ok(v(ocrFor(sid, empty)!.json), `empty: ${why(v)}`);
  // A transformative change finished now, an incident open now, an accepted POA&M item, and entries.
  const cid = createChange(u, sid, { title: "Add a region", description: "", emergency: true });
  saveScn(u, sid, cid, { ...EMPTY_SCN, type: "Transformative", explanation: "New infrastructure.", plannedStart: today });
  implementChange(u, sid, "rev5", cid);
  const iid = createIncident(u, sid, { title: "Credential stuffing", category: 1, impact: "Moderate", pii: false, detected_at: new Date(Date.now() - 3600_000).toISOString(), description: "", affected: "", affected_controls: "" });
  saveIec(u, sid, iid, { reportable: "yes", evaluatedAt: null, evaluation: "Customer data at risk", pain: 3, painNotes: "", coordinator: "", startedAt: null, detectionSource: "",
    functionalImpact: "", recoveryPlan: "", agencies: [], observedActivity: "", iocs: [], cves: [], responseActivities: "", resolvedAt: null });
  run("INSERT INTO poam_items(system_id, weakness, severity, status, risk_acceptance) VALUES (?, 'Legacy cipher', 'Low', 'Risk Accepted', 'Accepted')", sid);
  saveOcr(u, sid, empty, { from: ocrFor(sid, empty)!.row.period_from, to: ocrFor(sid, empty)!.row.period_to,
    entries: { dataChanges: ["New SSO option"], recommendations: ["Enable MFA"], agencies: ["Agency A"], acceptedSummary: "", feedbackSummary: "Asked about MFA." } });
  const full = ocrFor(sid, empty)!.json;
  assert.equal(full.transformativeChanges.length, 1);
  assert.equal(full.reportableIncidents.incidents.length, 1);
  assert.ok(v(full), `full: ${why(v)}`);
  assert.equal(v({ ...full, certificationPackageOverviewUri: "" }), false, "the schema requires the Certification Package Overview URI");
});
