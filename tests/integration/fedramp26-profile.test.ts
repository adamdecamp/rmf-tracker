// A system's FedRAMP 2026 certification profile is stored with its registration (v106) and selects the rules that apply.
import { test } from "node:test";
import assert from "node:assert/strict";
import { user, system, role } from "./fixtures.ts";

test("FedRAMP certification profile: saved, read back, audited as a change, and used to select rules", async () => {
  const { saveRegistration, registration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { fr26 } = await import("../../src/lib/fedramp26.ts");
  const { frProfile, frRules } = await import("../../src/lib/fedramp26-core.ts");
  const sid = system("TEST fedramp 2026 profile"), u = user(); role(u, sid, "ISSO");
  assert.equal(saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "B" }) > 0, true);
  const r = registration(sid);
  assert.deepEqual([r.fr_type, r.fr_path, r.fr_class], ["20x", "Program", "B"]);
  assert.equal(saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "B" }), 0, "no change");
  assert.throws(() => saveRegistration(u, sid, { ...EMPTY, fr_class: "E" }), /certification class/);
  const rules = frRules(fr26(), frProfile(r.fr_type, r.fr_path, r.fr_class)!);
  assert.ok(rules.some((x) => x.id === "SDR-CSX-KSI"));
  assert.equal(rules.find((x) => x.id === "CCM-QTR-MTG")?.force, "SHOULD");
});

test("FedRAMP 2026 parameter fill: blanks only, Rev. 5 only, audited; rules CSV follows the profile", async () => {
  const { frParamFill, fillFrParams } = await import("../../src/lib/fedramp26.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { csvExport } = await import("../../src/lib/exports.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { run, get, all } = await import("../../src/lib/db.ts");
  run(`INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES ('ac-6.1', 'rev5', 'ac', 'AC-6(1)', 'TEST control', 'ac-6.1', ?)`,
    JSON.stringify([{ id: "ac-06.01_odp.01", label: "" }, { id: "ac-06.01_odp.02", label: "" }, { id: "ac-06.01_odp.05", label: "" }]));
  const sid = system("TEST fedramp 2026 params"), u = user(); role(u, sid, "ISSO");
  run("UPDATE systems SET baseline = 'fedramp-moderate' WHERE id = ?", sid);
  run(`INSERT INTO system_controls(system_id, control_id, param_values) VALUES (?, 'ac-6.1', '{"ac-06.01_odp.05":"our own value"}')`, sid);
  const f = frParamFill(sid);
  assert.equal(f.total, 1, "odp.02 is blank and FedRAMP gives it; odp.05 already has a value; odp.01 has no FedRAMP value");
  assert.deepEqual(fillFrParams(u, sid), { parameters: 1, controls: 1 });
  const pv = JSON.parse(get<{ param_values: string }>("SELECT param_values FROM system_controls WHERE system_id = ? AND control_id = 'ac-6.1'", sid)!.param_values);
  assert.deepEqual(pv, { "ac-06.01_odp.05": "our own value", "ac-06.01_odp.02": "all functions not publicly accessible" });
  assert.equal(frParamFill(sid).total, 0);
  assert.ok(all<{ action: string }>("SELECT action FROM audit_log WHERE system_id = ?", sid).some((a) => /FedRAMP Consolidated Rules for 2026/.test(a.action)));
  const r4 = system("TEST fedramp 2026 params rev4");
  run("UPDATE systems SET control_rev = 'rev4' WHERE id = ?", r4);
  assert.deepEqual(frParamFill(r4), { controls: [], total: 0, available: 0 });
  // The rules CSV is a header alone until the profile is complete, then one row per applicable rule.
  assert.equal(csvExport(getSystem(sid)!, "fedramp-rules.csv")!.trim().split("\n").length, 1);
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C" });
  const lines = csvExport(getSystem(sid)!, "fedramp-rules.csv")!;
  assert.match(lines, /VDR-CSO-DET/);
});

test("FedRAMP 2026 responses: saved against the profile's rules, cleared when emptied, in the CSV and readiness", async () => {
  const { saveFrResponse, frResponses } = await import("../../src/lib/fedramp26.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { csvExport } = await import("../../src/lib/exports.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { readiness } = await import("../../src/lib/readiness.ts");
  const sid = system("TEST fedramp 2026 responses"), u = user(); role(u, sid, "ISSO");
  const R = (o: Record<string, unknown>) => ({ kind: "FRR" as const, item_id: "VDR-CSO-DET", stance: "Followed", explanation: "Weekly authenticated scans and a bug bounty.", cycle: "", verified_by: "", verified_on: null, ...o });
  assert.throws(() => saveFrResponse(u, sid, R({})), /certification type, path and class first/);
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C" });
  assert.throws(() => saveFrResponse(u, sid, R({ item_id: "SDR-CSX-KSI" })), /doesn't apply/, "a 20x-only rule");
  assert.throws(() => saveFrResponse(u, sid, R({ explanation: " " })), /how the rule is followed/);
  assert.equal(saveFrResponse(u, sid, R({ verified_by: "ISSM", verified_on: "2026-12-01" })), true);
  assert.equal(saveFrResponse(u, sid, { ...R({}), kind: "KSI", item_id: "KSI-CED-RAT", stance: "Demonstrated", cycle: "Quarterly" }), true, "KSIs can be answered on any profile");
  const got = frResponses(sid);
  assert.equal(got.length, 2);
  assert.equal(got.find((r) => r.item_id === "VDR-CSO-DET")!.release, "2026.11.02.01");
  const csv = csvExport(getSystem(sid)!, "fedramp-rules.csv")!;
  assert.match(csv.split("\n").find((l) => l.startsWith("VDR-CSO-DET"))!, /Followed,Weekly authenticated scans and a bug bounty\.,ISSM,2026-12-01/);
  const chk = readiness(sid).checks.find((c: { id: string }) => c.id === "fedramp-2026")!;
  assert.equal(chk.status, "warn");
  assert.doesNotMatch(chk.detail, /VDR-CSO-DET/, "answered");
  assert.equal(saveFrResponse(u, sid, R({ stance: "", explanation: "" })), true, "cleared");
  assert.equal(frResponses(sid).length, 1);
});

test("Security Decision Record: built from the profile, responses, selected controls and PPSM entries; gaps reported", async () => {
  const { sdrFor, saveFrResponse } = await import("../../src/lib/fedramp26.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { run } = await import("../../src/lib/db.ts");
  const sid = system("TEST fedramp sdr"), u = user(); role(u, sid, "ISSO");
  assert.equal(sdrFor(sid, "Test"), null, "no profile");
  assert.throws(() => saveRegistration(u, sid, { ...EMPTY, fr_cpo_uri: "ftp://x" }), /full https:\/\/ URI/);
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('ac-2', 'rev5', 'ac', 'AC-2', 'TEST control', 'ac-2')");
  run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement, param_values) VALUES (?, 'ac-2', 'Implemented', 'Reviewed monthly.', '{\"ac-02_odp.01\":\"monthly\"}')", sid);
  run("INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, service, purpose, status) VALUES (?, 443, 443, 'TCP', 'HTTPS', 'Web', 'Registered'), (?, 23, 23, 'TCP', 'Telnet', '', 'Removed')", sid, sid);
  saveFrResponse(u, sid, { kind: "FRR", item_id: "VDR-CSO-DET", stance: "Followed", explanation: "Weekly scans.", cycle: "", verified_by: "ISSM", verified_on: "2026-12-01" });
  const r = sdrFor(sid, "Test User")!;
  assert.equal(r.gaps.uri, true);
  assert.ok(r.gaps.rules.length > 100 && !r.gaps.rules.includes("VDR-CSO-DET"));
  assert.deepEqual(r.sdr.fedRampRequirements.map((x) => x.frrID), ["VDR-CSO-DET"]);
  assert.deepEqual(r.sdr.securityControls, [{ controlId: "AC-2", parameterValues: [{ parameterId: "ac-02_odp.01", parameterValue: "monthly" }], controlImplementationStatus: "Implemented", controlImplementationDescription: "Reviewed monthly." }]);
  assert.deepEqual(r.sdr.portsAndProtocols, [{ serviceName: "HTTPS", portNumber: "443", transportProtocol: "TCP", purpose: "Web (Inbound)" }]);
  assert.equal(r.sdr.metadata.updateSource, "RAMP, exported by Test User");
});

test("Significant change evaluation: saved on a change, notices marked sent, listed while due, and the JSON built", async () => {
  const { createChange, analyzeChange, saveScn, markScnSent, scnFor, scnOutstanding } = await import("../../src/lib/changes.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { EMPTY_SCN } = await import("../../src/lib/fedramp-scn-core.ts");
  const sid = system("TEST fedramp scn"), u = user(), viewer = user(); role(u, sid, "ISSO"); role(viewer, sid, "SCA");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json", fr_id: "FR1234567890" });
  assert.throws(() => saveRegistration(u, sid, { ...EMPTY, fr_id: "FR 1;" }), /letters and digits/);
  const cid = createChange(u, sid, { title: "Add a region", description: "Second region", emergency: false });
  analyzeChange(u, sid, cid, { security_impact: "Moderate", analysis: "New boundary segment; SC-7 and CP-7 affected.", affected_controls: "SC-7, CP-7(1)", reauth_required: false });
  const x = { ...EMPTY_SCN, type: "Transformative" as const, explanation: "New infrastructure.", plan: "Phased", plannedStart: "2099-06-01", sent: {} };
  assert.throws(() => saveScn(viewer, sid, cid, x), /roles/);
  assert.throws(() => saveScn(u, sid, cid, { ...x, explanation: "" }), /Explain why/);
  saveScn(u, sid, cid, x);
  markScnSent(u, sid, cid, "initial", "2099-01-02");
  const r = scnFor(sid, cid, "2099-05-01")!;
  assert.equal(r.schedule.find((n) => n.key === "initial")!.state, "Sent");
  assert.equal(r.schedule.find((n) => n.key === "final")!.state, "Due");
  assert.deepEqual(r.json!.impactedControls, ["SC-7", "CP-7(1)"]);
  assert.equal(r.json!.certificationPackageOverviewUri, "https://example.com/cpo.json");
  assert.deepEqual(scnOutstanding(sid, "2099-05-01").map((o) => o.n.key), ["final"]);
  // Saving the evaluation again keeps the sent dates.
  saveScn(u, sid, cid, { ...x, reason: "Capacity" });
  assert.equal(scnFor(sid, cid, "2099-05-01")!.s.sent.initial, "2099-01-02");
  markScnSent(u, sid, cid, "initial", null);
  assert.equal(scnFor(sid, cid, "2099-05-01")!.s.sent.initial, undefined);
});

test("FedRAMP incident evaluation: saved on an incident with rating history and timeline entries; reports sent; report built", async () => {
  const { createIncident, saveIec, markIecSent, iecReportFor, incidentEvents } = await import("../../src/lib/incidents.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const sid = system("TEST fedramp iec"), u = user(), other = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  const iid = createIncident(u, sid, { title: "Credential stuffing", category: 1, impact: "Moderate", pii: false, detected_at: "2026-11-30T14:02:00.000Z", description: "Login abuse", affected: "", affected_controls: "" });
  const f = { reportable: "yes" as const, evaluatedAt: "2026-11-30T15:00:00.000Z", evaluation: "Customer data at risk", pain: 5, painNotes: "", coordinator: "IR lead", startedAt: null, detectionSource: "SIEM",
    functionalImpact: "", recoveryPlan: "", agencies: ["Agency A"], observedActivity: "", iocs: [], cves: [], responseActivities: "", resolvedAt: null };
  assert.throws(() => saveIec(other, sid, iid, f), /system role/);
  assert.throws(() => markIecSent(u, sid, iid, "Initial", "2026-11-30T16:00:00.000Z"), /Only a FedRAMP Reportable Incident/);
  saveIec(u, sid, iid, f);
  saveIec(u, sid, iid, { ...f, pain: 3 });
  const r = iecReportFor(sid, iid, "Initial")!;
  assert.deepEqual(r.report!.potentialImpact, { historicalRating: [5], currentRating: 3 });
  assert.equal(r.report!.certificationPackageOverviewUri, "https://example.com/cpo.json");
  markIecSent(u, sid, iid, "Initial", "2026-11-30T16:00:00.000Z");
  assert.deepEqual(iecReportFor(sid, iid, "Initial")!.x.sent, [{ type: "Initial", at: "2026-11-30T16:00:00.000Z" }]);
  assert.ok(incidentEvents(iid).some((e) => /N3/.test(e.text)) && incidentEvents(iid).some((e) => e.text === "FedRAMP Initial Incident Report sent"));
  assert.match(iecReportFor(sid, iid, "Final")!.error!, /resolved/);
});

test("Ongoing Certification Reports: started for the next period, agencies carried over, sent date sets the next due date", async () => {
  const { createOcr, saveOcr, markOcrSent, ocrFor, ocrPicture } = await import("../../src/lib/fedramp-ocr.ts");
  const { run } = await import("../../src/lib/db.ts");
  const sid = system("TEST fedramp ocr"), u = user(), other = user(); role(u, sid, "ISSO");
  run("INSERT INTO poam_items(system_id, weakness, severity, status, risk_acceptance) VALUES (?, 'Legacy cipher', 'Low', 'Risk Accepted', 'AO accepted')", sid);
  assert.throws(() => createOcr(other, sid), /role/);
  const a = createOcr(u, sid, "2026-12-01");
  saveOcr(u, sid, a, { from: "2026-09-01", to: "2026-11-30", entries: { dataChanges: [], recommendations: [], agencies: ["Agency A", " "], acceptedSummary: "", feedbackSummary: "" } });
  assert.throws(() => saveOcr(u, sid, a, { from: "2026-12-01", to: "2026-11-30", entries: { dataChanges: [], recommendations: [], agencies: [], acceptedSummary: "", feedbackSummary: "" } }), /ends before/);
  const r = ocrFor(sid, a)!;
  assert.deepEqual(r.json.activeAgencies, ["Agency A"]);
  assert.match(r.json.acceptedVulnerabilities, /^1 accepted vulnerability \(1 Low\)/);
  assert.equal(ocrPicture(sid).due, null, "nothing sent yet");
  markOcrSent(u, sid, a, "2026-12-05");
  assert.equal(ocrPicture(sid, "2027-03-01").due, "2027-02-28");
  assert.equal(ocrPicture(sid, "2027-03-01").overdue, true);
  const b = createOcr(u, sid);
  const rb = ocrFor(sid, b)!;
  assert.deepEqual([rb.row.period_from, rb.row.period_to, rb.entries.agencies], ["2026-12-01", "2027-02-28", ["Agency A"]]);
});

test("Certification Package Overview: saved entries, identification from the registration, providers and the next OCR date", async () => {
  const { saveCpo, cpoFor } = await import("../../src/lib/fedramp-cpo.ts");
  const { createOcr, markOcrSent } = await import("../../src/lib/fedramp-ocr.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { EMPTY_CPO } = await import("../../src/lib/fedramp-cpo-core.ts");
  const { run } = await import("../../src/lib/db.ts");
  const sid = system("TEST fedramp cpo"), u = user(), other = user(); role(u, sid, "ISSO");
  run("UPDATE systems SET acronym = 'TCPO', description = 'A ticketing service.' WHERE id = ?", sid);
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_id: "FR1234567890" });
  run("INSERT INTO external_providers(system_id, name, authorization, fedramp_id) VALUES (?, 'Example IaaS', 'FedRAMP High', 'FR0000000001')", sid);
  const e = { ...EMPTY_CPO, providerName: "Example Co", website: "https://example.com", logo: "https://example.com/logo.png", deploymentModel: "Public Cloud",
    contacts: [{ type: "Security", name: "", email: "security@example.com", phone: "" }, { type: "Sales", name: "", email: "sales@example.com", phone: "" }] };
  assert.throws(() => saveCpo(other, sid, e), /role/);
  assert.throws(() => saveCpo(u, sid, { ...e, logo: "https://example.com/logo" }), /PNG/);
  saveCpo(u, sid, e);
  markOcrSent(u, sid, createOcr(u, sid, "2026-12-01"), "2026-12-01");
  const r = cpoFor(sid);
  assert.deepEqual(r.gaps, []);
  assert.equal(r.json.serviceIdentification.fedRampPackageId, "FR1234567890");
  assert.equal(r.json.serviceIdentification.serviceAcronym, "TCPO");
  assert.ok(r.json.serviceProperties.nextOngoingCertificationReportDate);
  assert.deepEqual(r.json.thirdPartyInformationResources!.certified, [{ fedRampCertifiedThirdPartyInformationResource: "FR0000000001", useCase: "FedRAMP High" }]);
});

test("rules release check: refused off the allow list (recorded), then reads GitHub's answer (fetch stubbed)", async () => {
  const { checkFr26Release, fr26ReleaseCheck } = await import("../../src/lib/fedramp26.ts");
  const { setSetting } = await import("../../src/lib/db.ts");
  setSetting("network_mode", "connected");
  setSetting("allowed_hosts", "raw.githubusercontent.com");
  await assert.rejects(checkFr26Release(), /api\.github\.com is not on the allow list/);
  assert.match(fr26ReleaseCheck().error!, /api\.github\.com is not on the allow list/);
  setSetting("allowed_hosts", "api.github.com");
  const real = globalThis.fetch, seen: { url: string; ua: string | null }[] = [];
  globalThis.fetch = (async (url: URL | string, init?: RequestInit) => {
    seen.push({ url: String(url), ua: new Headers(init?.headers).get("user-agent") });
    return new Response(JSON.stringify({ tag_name: "2026.12.15.01", published_at: "2026-12-16T10:00:00Z", html_url: "https://github.com/FedRAMP/rules/releases/tag/2026.12.15.01" }), { status: 200 });
  }) as typeof fetch;
  try {
    const c = await checkFr26Release();
    assert.deepEqual([c.bundled, c.last?.tag, c.state, c.error], ["2026.11.02.01", "2026.12.15.01", "newer", null]);
    assert.deepEqual(seen, [{ url: "https://api.github.com/repos/FedRAMP/rules/releases/latest", ua: "RAMP" }], "a generic user agent; nothing about the installation");
  } finally { globalThis.fetch = real; setSetting("network_mode", "airgapped"); }
});

test("registering a system: the initial registration profile is saved once by whoever registers it, then edits need a role", async () => {
  const { initialRegistration, registration, saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const sid = system("TEST registered by workflow"), viewer = user();
  // Whoever registers the system may set its first profile, whatever role they take (here none yet).
  initialRegistration(viewer, sid, { ...EMPTY, classification: "CUI", networks: ["Commercial cloud"], cloud_model: "SaaS", cloud_level: "FedRAMP Moderate", fr_type: "Rev5", fr_path: "Agency", fr_class: "C" });
  const r = registration(sid);
  assert.deepEqual([r.classification, r.networks, r.cloud_model, r.fr_class], ["CUI", ["Commercial cloud"], "SaaS", "C"]);
  assert.throws(() => initialRegistration(viewer, sid, { ...EMPTY }), /already has a registration profile/);
  assert.throws(() => saveRegistration(viewer, sid, { ...EMPTY, classification: "Secret" }), /role|roles/i);
  assert.throws(() => initialRegistration(viewer, system("TEST bad reg"), { ...EMPTY, fr_class: "E" }), /certification class/);
});
