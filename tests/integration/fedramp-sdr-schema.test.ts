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

test("vulnerability reports (detail, accepted info, history) validate against FedRAMP's VER schemas", async () => {
  const { openFrVuln, saveFrVuln, verReports } = await import("../../src/lib/fedramp-ver.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const files: Record<string, string> = {
    vdt: "fedramp-vulnerability-detail-report-schema-2026-06-24.json", avi: "fedramp-accepted-vulnerability-info-schema-2026-06-24.json", history: "fedramp-historical-ver-activity-schema-2026-06-24.json" };
  const hashes: Record<string, string> = { vdt: "5e9499e8cb9d0367c888ce41040175270fc9f007ae4f61d0ced34cca81cfe497", avi: "2b0b758205b7cae4695a758a6a1b0a98d128972913aad2afdb9bc2e2207192d0", history: "dbbddb51ee25bfe9568c1dcfe1047ea206539dc91dad1fd2658f1a5accf2a6fb" };
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  const v = Object.fromEntries(Object.entries(files).map(([k, f]) => {
    assert.equal(crypto.createHash("sha256").update(read(f)).digest("hex"), hashes[k], f);
    return [k, ajv.compile(JSON.parse(read(f).toString("utf8")))];
  }));
  const sid = system("TEST ver schema"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  const ev = { title: "", detection_source: "Penetration test", evaluated_at: "2026-11-03T10:00:00.000Z", irv: 1, lev: 1, pain: 4, next_at: null, next_rating: null,
    accepted: 0, acceptance: "", disposition: "", disposed_at: null, impact: "Disruptive to several agencies", supplementary: "" };
  const open = openFrVuln(u, sid, { source: "manual", title: "Weak TLS on web tier", detected_at: "2026-11-01T10:00:00.000Z", detection_source: "Penetration test" });
  saveFrVuln(u, sid, open, { ...ev, title: "Weak TLS on web tier" }, "2026-11-04T00:00:00.000Z");
  saveFrVuln(u, sid, open, { ...ev, title: "Weak TLS on web tier", pain: 2, next_at: "2026-12-20T00:00:00.000Z", next_rating: 1, supplementary: "WAF rule in place" }, "2026-11-06T00:00:00.000Z");
  const acc = openFrVuln(u, sid, { source: "manual", title: "Session timeout", detected_at: "2026-11-02T10:00:00.000Z", detection_source: "Bug bounty" });
  saveFrVuln(u, sid, acc, { ...ev, title: "Session timeout", pain: 2, irv: 0, accepted: 1, acceptance: "Vendor limitation; compensating re-authentication." });
  const closed = openFrVuln(u, sid, { source: "manual", title: "False alarm", detected_at: "2026-11-03T10:00:00.000Z", detection_source: "Scanner" });
  saveFrVuln(u, sid, closed, { ...ev, title: "False alarm", pain: 0, disposition: "False Positive", disposed_at: "2026-11-04T00:00:00.000Z" });
  openFrVuln(u, sid, { source: "manual", title: "Not yet evaluated", detected_at: "2026-11-20T10:00:00.000Z", detection_source: "Disclosure" });
  const r = verReports(sid, "2026-11-01T00:00:00.000Z", "2026-11-30T23:59:59.999Z", "2026-12-01T00:00:00.000Z");
  assert.equal(r.vdt.vulnerabilities.length, 3);
  assert.equal(r.avi.acceptedVulnerabilities.length, 1);
  for (const k of ["vdt", "avi", "history"] as const) assert.ok(v[k](r[k]), `${k}: ${why(v[k])}`);
  assert.ok(r.vdt.vulnerabilities.some((x) => x.overdueStatus.isOverdue && x.overdueStatus.explanation), "an overdue record carries its explanation, as the schema requires");
  assert.equal(v.vdt({ ...r.vdt, certificationPackageOverviewUri: "" }), false);
});

test("Certification Package Overview validates against FedRAMP's FRC-CSO-PKG schema; without a Sales contact it doesn't", async () => {
  const { saveCpo, cpoFor } = await import("../../src/lib/fedramp-cpo.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { EMPTY_CPO } = await import("../../src/lib/fedramp-cpo-core.ts");
  const F = "fedramp-certification-package-overview-schema-2026-06-24.json";
  assert.equal(crypto.createHash("sha256").update(read(F)).digest("hex"), "636f2a4d88c2afd2b39580b6c59d452fd79238fa4aba9d00ae56405e0d8475c4");
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  const v = ajv.compile(JSON.parse(read(F).toString("utf8")));
  const sid = system("TEST cpo schema"), u = user(); role(u, sid, "ISSO");
  run("UPDATE systems SET acronym = 'EXT', description = 'Ticketing for agencies.' WHERE id = ?", sid);
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "C", fr_id: "FR1234567890" });
  run("INSERT INTO external_providers(system_id, name, authorization, fedramp_id) VALUES (?, 'Example IaaS', 'FedRAMP High', 'FR0000000001'), (?, 'Email relay', '', '')", sid, sid);
  const full = { ...EMPTY_CPO, providerName: "Example Co", uei: "ABCDEFGH1234", website: "https://example.com", logo: "https://example.com/logo.png", deploymentModel: "Public Cloud", categories: ["Customer Service"],
    trustCenter: { types: ["Trust Center"], url: "https://trust.example.com", description: "Package documents", auth: true, access: "Request through the agency form." },
    secureConfig: { types: ["Secure Configuration Guidance"], url: "https://docs.example.com/scg", description: "Secure configuration guide", auth: false, access: "" },
    repositories: [{ types: ["Assessment Reports"], url: "https://trust.example.com/reports", description: "Assessment reports", auth: false, access: "" }],
    contacts: [{ type: "Security", name: "Security team", email: "security@example.com", phone: "202-555-0123" }, { type: "Sales", name: "Sales", email: "sales@example.com", phone: "(800) 555-0199 ext. 42" }],
    assessorName: "Example 3PAO", assessorId: "123456", advisors: ["Advisor LLC"], services: [{ name: "Tickets", description: "Core service", available: "2026-01-01" }], thirdPartyUse: { "Email relay": "Outbound notifications" } };
  saveCpo(u, sid, full);
  const r = cpoFor(sid);
  assert.deepEqual(r.gaps, []);
  assert.ok(v(r.json), `full: ${why(v)}`);
  saveCpo(u, sid, { ...EMPTY_CPO, providerName: "Example Co", website: "https://example.com", logo: "https://example.com/l.svg", deploymentModel: "Public Cloud",
    contacts: [{ type: "Security", name: "", email: "", phone: "" }, { type: "Sales", name: "", email: "", phone: "" }] });
  assert.ok(v(cpoFor(sid).json), `minimal: ${why(v)}`);
  saveCpo(u, sid, { ...EMPTY_CPO, providerName: "Example Co", website: "https://example.com", logo: "https://example.com/l.svg", deploymentModel: "Public Cloud", contacts: [{ type: "Security", name: "", email: "", phone: "" }] });
  const noSales = cpoFor(sid);
  assert.deepEqual(noSales.gaps, ["a Sales contact"]);
  assert.equal(v(noSales.json), false, "the schema requires a Sales contact (CDS-CSO-PUB)");
});

test("KSI tests and evidence (an artifact and outside evidence) reach the Security Decision Record, which still validates", async () => {
  const { sdrFor, saveFrResponse, frResponses } = await import("../../src/lib/fedramp26.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  const v = ajv.compile(JSON.parse(read("fedramp-security-decision-record-schema-2026-06-24.json").toString("utf8")));
  const sid = system("TEST sdr evidence"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  const art = Number(run("INSERT INTO artifacts(system_id, title, filename, stored_name, mime, size, sha256) VALUES (?, 'Training completion report', 'training.pdf', 'x', 'application/pdf', 10, 'abc123')", sid).lastInsertRowid);
  const other = Number(run("INSERT INTO artifacts(system_id, title, filename, stored_name, mime, size, sha256) VALUES (?, 'Elsewhere', 'e.pdf', 'y', 'application/pdf', 10, 'def')", system("TEST other sys")).lastInsertRowid);
  const base = { kind: "KSI" as const, item_id: "KSI-CED-RAT", stance: "Demonstrated", explanation: "Training is reviewed quarterly.", cycle: "Quarterly", verified_by: "", verified_on: null };
  assert.throws(() => saveFrResponse(u, sid, { ...base, evidence: [{ type: "Report", artifact_id: other }] }), /isn't on this system/);
  assert.throws(() => saveFrResponse(u, sid, { ...base, evidence: [{ type: "Memo", artifact_id: art }] }), /evidence type/);
  saveFrResponse(u, sid, { ...base, tests: ["Quarterly review of completion data"], evidence: [{ type: "Report", artifact_id: art }, { type: "Log", description: "LMS export", location: "https://lms.example.com/export", date: "2026-11-30" }] });
  assert.equal(frResponses(sid)[0].evidence!.length, 2);
  const k = sdrFor(sid, "Test")!.sdr.keySecurityIndicators!.find((x) => x.ksiId === "KSI-CED-RAT")!;
  assert.deepEqual(k.ksiTests, ["Quarterly review of completion data"]);
  assert.match(k.ksiEvidence[0].evidenceDescription!, /Training completion report \(training\.pdf, SHA-256 abc123\)/);
  assert.equal(k.ksiEvidence[1].evidenceLocation, "https://lms.example.com/export");
  assert.ok(v(sdrFor(sid, "Test")!.sdr), why(v));
  // Evidence and tests are kept only for KSIs.
  saveFrResponse(u, sid, { kind: "FRR", item_id: "VDR-CSO-DET", stance: "Followed", explanation: "Scans.", cycle: "", verified_by: "", verified_on: null, tests: ["x"], evidence: [{ type: "Log", description: "y" }] });
  assert.deepEqual([frResponses(sid).find((r) => r.kind === "FRR")!.tests, frResponses(sid).find((r) => r.kind === "FRR")!.evidence], [[], []]);
});
