// The FedRAMP Security Decision Record as RAMP builds it for FedRAMP's draft schema (FedRAMP/schemas, 2026-06-24): how
// responses, controls and ports map, and where the rules' statuses and the schema's enum differ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSdr, sdrGaps, type SdrInput } from "../src/lib/fedramp-sdr-core.ts";

const base: SdrInput = {
  cpoUri: "https://example.com/cpo.json", version: "v", lastUpdated: "2026-12-01T10:00:00.000Z", updateSource: "RAMP, exported by Test", type: "Rev5",
  rules: [{ id: "VDR-CSO-DET", stance: "Followed", explanation: " Weekly scans. ", verified_by: "ISSM", verified_on: "2026-12-01" },
    { id: "AFC-CSO-INB", stance: "Not followed", explanation: "Reason and risk.", verified_by: "", verified_on: null },
    { id: "AFC-CSO-NOC", stance: "", explanation: "", verified_by: "", verified_on: null }],
  ksis: [{ id: "KSI-CED-RAT", stance: "Demonstrated", explanation: "Training reviewed.", cycle: "Quarterly", verified_by: "", verified_on: null }],
  controls: [{ label: "AC-2", impl_status: "Implemented", impl_statement: "Accounts reviewed.", params: { "ac-02_odp.01": "monthly", "ac-02_odp.02": " " }, provider: null, inherited: false },
    { label: "PE-3", impl_status: "Not Applicable", impl_statement: "", params: {}, provider: "Cloud", inherited: true },
    { label: "CP-9", impl_status: "Planned", impl_statement: "Backups next quarter.", params: {}, provider: null, inherited: false }],
  ports: [{ service: "HTTPS", port_low: 443, port_high: 443, protocol: "TCP", purpose: "Web", direction: "Inbound" }, { service: "", port_low: 1000, port_high: 1010, protocol: "UDP", purpose: "", direction: "" }],
};

test("rules: answered ones only, status and statements mapped, assessment left to the independent assessor", () => {
  const d = buildSdr(base);
  assert.deepEqual(d.fedRampRequirements, [
    { frrID: "VDR-CSO-DET", frrImplementationStatus: "Implemented", frrImplementation: ["Weekly scans."], frrValidation: ["Verified, or the reason for not implementing accepted, by ISSM on 2026-12-01."], frrAssessment: [] },
    { frrID: "AFC-CSO-INB", frrImplementationStatus: "Not Implemented", frrImplementation: ["Reason and risk."], frrValidation: [], frrAssessment: [] }]);
  assert.deepEqual(d.metadata, { version: "v", lastUpdated: "2026-12-01T10:00:00.000Z", updateSource: "RAMP, exported by Test" });
  assert.equal(d.certificationPackageOverviewUri, "https://example.com/cpo.json");
});

test("controls (Rev5): statuses outside the schema's enum are stated in the text; blank parameters dropped; inheritance named", () => {
  const c = buildSdr(base).securityControls!;
  assert.deepEqual(c[0], { controlId: "AC-2", parameterValues: [{ parameterId: "ac-02_odp.01", parameterValue: "monthly" }], controlImplementationStatus: "Implemented", controlImplementationDescription: "Accounts reviewed." });
  assert.deepEqual(c[1], { controlId: "PE-3", controlImplementationDescription: "Implementation status: Not Applicable. Inherited from Cloud." });
  assert.equal(c[2].controlImplementationStatus, undefined);
  assert.match(c[2].controlImplementationDescription!, /^Implementation status: Planned\. Backups/);
  assert.equal("keySecurityIndicators" in buildSdr(base), false, "KSIs are for 20x");
});

test("20x: KSIs with the cycle and the schema's required (empty) tests and evidence; no Rev5 controls", () => {
  const d = buildSdr({ ...base, type: "20x" });
  assert.deepEqual(d.keySecurityIndicators, [{ ksiId: "KSI-CED-RAT", ksiImplementationStatus: "Implemented", ksiImplementation: ["Training reviewed.", "Cycle: Quarterly"], ksiValidation: [], ksiAssessment: [], ksiTests: [], ksiEvidence: [] }]);
  assert.equal("securityControls" in d, false);
});

test("ports: single ports and ranges, the service named or derived, direction kept with the purpose", () => {
  assert.deepEqual(buildSdr(base).portsAndProtocols, [
    { serviceName: "HTTPS", portNumber: "443", transportProtocol: "TCP", purpose: "Web (Inbound)" },
    { serviceName: "UDP 1000", portNumber: "1000-1010", transportProtocol: "UDP" }]);
  assert.equal("portsAndProtocols" in buildSdr({ ...base, ports: [] }), false);
});

test("gaps: the overview URI must be a full https URI; unanswered rules and KSIs listed", () => {
  const g = sdrGaps({ cpoUri: "http://x", ruleIds: ["A", "B"], ksiIds: ["K"], answered: new Set(["FRR:A"]) });
  assert.deepEqual(g, { uri: false, rules: ["B"], ksis: ["K"] });
  assert.equal(sdrGaps({ cpoUri: "https://example.com/p", ruleIds: [], ksiIds: [], answered: new Set() }).uri, true);
});

test("KSI tests and evidence: mapped into ksiTests and ksiEvidence, blank tests dropped", () => {
  const d = buildSdr({ ...base, type: "20x", ksis: [{ ...base.ksis[0], tests: ["Quarterly training review", " "], evidence: [
    { type: "Report", description: "Training completion report", lastUpdated: "2026-11-30T10:00:00Z" },
    { type: "Log", description: "LMS export", location: "https://lms.example.com/export" }] }] });
  const k = d.keySecurityIndicators![0];
  assert.deepEqual(k.ksiTests, ["Quarterly training review"]);
  assert.deepEqual(k.ksiEvidence, [{ evidenceType: "Report", evidenceDescription: "Training completion report", lastUpdated: "2026-11-30" },
    { evidenceType: "Log", evidenceDescription: "LMS export", evidenceLocation: "https://lms.example.com/export" }]);
});
