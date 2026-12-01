import { test } from "node:test";
import assert from "node:assert/strict";
import { checks, csspStatus, connectionStatus, inputProblem, isDod, EMPTY, type Registration } from "../src/lib/registration-core.ts";
import { connectionReminder } from "../src/lib/reminder-core.ts";

const today = "2026-11-28";
const r = (o: Partial<Registration> = {}): Registration => ({ ...EMPTY, ...o });
const sys = (o: Partial<Parameters<typeof checks>[1]> = {}) => ({ impact: "Moderate", conf: "Moderate", avail: "Moderate", baseline: "nist-moderate", registered: false, ...o });
const texts = (x: ReturnType<typeof checks>) => x.map((c) => `${c.level}: ${c.text}`).join("\n");

test("classification and networks", () => {
  const t = texts(checks(r({ classification: "Secret", networks: ["NIPRNet", "SIPRNet"] }), sys(), today));
  assert.match(t, /red: A Secret system is connected to NIPRNet/);
  assert.match(t, /red: .*national security systems/);
  assert.doesNotMatch(t, /SIPRNet carries/);
  assert.match(texts(checks(r({ classification: "CUI", networks: ["SIPRNet"] }), sys(), today)), /SIPRNet carries Secret data, but the system is marked CUI/);
  assert.match(texts(checks(r({ classification: "Secret", nss: true, networks: ["JWICS"] }), sys({ baseline: "cnssi-moderate" }), today)), /JWICS carries Top Secret/);
  assert.equal(checks(r({ classification: "Secret", nss: true, networks: ["SIPRNet"], cssp_provider: "DISA", cssp_expires: "2027-06-01", connection_approval: "ATC", connection_expires: "2027-06-01", mission_criticality: "Mission Support" }), sys({ baseline: "cnssi-moderate" }), today).length, 0);
  assert.match(texts(checks(r({ networks: ["Standalone", "Internet (public-facing)"] }), sys(), today)), /standalone/);
});

test("NSS and baseline", () => {
  assert.match(texts(checks(r({ nss: true }), sys(), today)), /amber: National security systems use the CNSSI 1253/);
  assert.match(texts(checks(r(), sys({ baseline: "cnssi-high" }), today)), /not marked NSS/);
});

test("cloud levels", () => {
  assert.match(texts(checks(r({ classification: "CUI", cloud_model: "SaaS", cloud_level: "IL2" }), sys(), today)), /red: IL2 is for public or non-CUI/);
  assert.match(texts(checks(r({ classification: "Secret", nss: true, cloud_model: "IaaS", cloud_level: "IL5" }), sys(), today)), /red: IL5 is for unclassified/);
  assert.match(texts(checks(r({ classification: "CUI", cloud_model: "IaaS", cloud_level: "IL4" }), sys({ conf: "High", impact: "High" }), today)), /IL5 or above/);
  assert.match(texts(checks(r({ cloud_model: "SaaS", cloud_level: "FedRAMP Moderate" }), sys({ impact: "High" }), today)), /red: The system is High impact, but .* FedRAMP Moderate/);
  assert.equal(texts(checks(r({ cloud_model: "SaaS", cloud_level: "FedRAMP High" }), sys({ impact: "High", baseline: "nist-high" }), today)), "");
  assert.match(texts(checks(r({ cloud_model: "PaaS" }), sys(), today)), /no DoD impact level or FedRAMP/);
});

test("CSSP", () => {
  assert.deepEqual(csspStatus(r(), today), { status: "None", days: null });
  assert.equal(csspStatus(r({ cssp_provider: "DISA", cssp_expires: "2026-11-01" }), today).status, "Expired");
  assert.equal(csspStatus(r({ cssp_provider: "DISA", cssp_expires: "2027-01-15" }), today).status, "Expiring");
  assert.equal(csspStatus(r({ cssp_provider: "DISA", cssp_expires: "2027-11-01" }), today).status, "Current");
  assert.match(texts(checks(r({ networks: ["NIPRNet"] }), sys(), today)), /No CSSP alignment/);
  assert.doesNotMatch(texts(checks(r({ networks: ["Agency intranet"] }), sys(), today)), /CSSP/); // civilian systems are not DoD
  assert.match(texts(checks(r({ cssp_provider: "DISA", cssp_expires: "2026-11-01" }), sys(), today)), /red: The CSSP agreement with DISA expired 27 day/);
  assert.ok(isDod(r({ cloud_level: "IL4" })) && !isDod(r({ cloud_level: "FedRAMP High" })));
});

test("completeness, HVA, criticality and input", () => {
  assert.match(texts(checks(r(), sys({ registered: true }), today)), /incomplete: classification, networks/);
  assert.match(texts(checks(r({ networks: ["NIPRNet"], classification: "CUI" }), sys({ registered: true }), today)), /incomplete: mission criticality/);
  assert.match(texts(checks(r({ hva: true }), sys(), today)), /HVA identifier/);
  assert.match(texts(checks(r({ mission_criticality: "Mission Critical" }), sys({ avail: "Low" }), today)), /availability is categorized Low/);
  assert.match(inputProblem(r({ networks: ["Telnet"] }))!, /network/);
  assert.match(inputProblem(r({ cssp_provider: "DISA", cssp_signed: "2026-05-01", cssp_expires: "2026-01-01" }))!, /before it was signed/);
  assert.match(inputProblem(r({ cssp_expires: "2027-01-01" }))!, /Name the CSSP/);
  assert.equal(inputProblem(r({ classification: "CUI", networks: ["NIPRNet"], cloud_model: "SaaS", cloud_level: "IL4" })), null);
});

test("CUI needs at least Moderate confidentiality (32 CFR 2002.14(c)(2))", () => {
  assert.match(texts(checks(r({ classification: "CUI" }), sys({ conf: "Low", impact: "Low" }), today)), /red: Marked CUI, but confidentiality is categorized Low; CUI is protected at no less than Moderate confidentiality/);
  assert.match(texts(checks(r({ classification: "Unclassified" }), sys({ conf: "Low", cui: true }), today)), /red: Required to meet SP 800-171 or CMMC Level 2 or 3, but confidentiality is categorized Low/);
  assert.doesNotMatch(texts(checks(r({ classification: "CUI" }), sys({ conf: "Moderate" }), today)), /2002\.14/);
  assert.doesNotMatch(texts(checks(r({ classification: "Unclassified" }), sys({ conf: "Low" }), today)), /2002\.14/);
});

test("DISN connection approval (ATC or IATC)", () => {
  const nipr = (o: Partial<Registration> = {}) => r({ networks: ["NIPRNet"], cssp_provider: "DISA", cssp_expires: "2027-11-01", ...o });
  assert.deepEqual(connectionStatus(r({ networks: ["Agency intranet"] }), today), { status: "Not needed", days: null });
  assert.equal(connectionStatus(nipr(), today).status, "None");
  assert.equal(connectionStatus(nipr({ connection_approval: "ATC" }), today).status, "No dates");
  assert.deepEqual(connectionStatus(nipr({ connection_approval: "ATC", connection_expires: "2027-01-15" }), today), { status: "Expiring", days: 48 });
  assert.equal(connectionStatus(nipr({ connection_approval: "IATC", connection_expires: "2026-11-01" }), today).status, "Expired");
  assert.equal(connectionStatus(nipr({ connection_approval: "ATC", connection_expires: "2027-11-01" }), today).status, "Current");
  const t = (o: Partial<Registration>, s = {}) => texts(checks(nipr(o), sys(s), today));
  assert.match(t({}), /amber: Connected to NIPRNet, but no DISN connection approval \(ATC or IATC\) is recorded\./);
  assert.match(t({ networks: ["NIPRNet", "SIPRNet"], classification: "Secret", nss: true }, { baseline: "cnssi-moderate" }), /Connected to NIPRNet and SIPRNet/);
  assert.match(t({ connection_approval: "Pending" }), /amber: The DISN connection approval for NIPRNet is pending\./);
  assert.match(t({ connection_approval: "Not required" }), /marked not required, but the system connects to NIPRNet/);
  assert.match(t({ connection_approval: "IATC", connection_expires: "2026-11-01" }), /red: The IATC expired 27 day\(s\) ago; the DISN connection is no longer approved\./);
  assert.match(t({ connection_approval: "ATC", connection_expires: "2027-01-15" }), /amber: The ATC expires in 48 day\(s\)\./);
  assert.match(t({ connection_approval: "ATC" }), /amber: An ATC is recorded, but no expiration date\./);
  assert.match(t({ connection_approval: "ATC", connection_expires: "2028-06-01" }, { ato_expires: "2027-09-30" }), /amber: The ATC \(expires 2028-06-01\) outlasts the authorization it rests on, which ends 2027-09-30\./);
  assert.doesNotMatch(t({ connection_approval: "ATC", connection_expires: "2027-09-30" }, { ato_expires: "2027-09-30" }), /outlasts|DISN|ATC/);
  assert.match(texts(checks(r({ connection_approval: "ATC", connection_expires: "2027-09-30" }), sys(), today)), /An ATC is recorded, but neither NIPRNet nor SIPRNet is among the networks/);
  assert.doesNotMatch(texts(checks(r({ networks: ["JWICS"], classification: "Top Secret", nss: true }), sys({ baseline: "cnssi-high" }), today)), /DISN/, "JWICS is not asked about");
  assert.match(inputProblem(r({ connection_approval: "ATO" }))!, /Unknown connection approval/);
  assert.match(inputProblem(r({ connection_approval: "Pending", connection_expires: "2027-01-01" }))!, /goes with an ATC or IATC/);
  assert.equal(inputProblem(r({ networks: ["NIPRNet"], connection_approval: "IATC", connection_expires: "2027-01-01" })), null);
  const rem = (status: string) => connectionReminder({ system_id: 4, system: "DMA", approval: "IATC", status, expires: "2026-12-20" });
  assert.equal(rem("Current"), null);
  assert.deepEqual(rem("Expiring") && { k: rem("Expiring")!.kind, u: rem("Expiring")!.urgency, t: rem("Expiring")!.title, p: rem("Expiring")!.path },
    { k: "Authorization", u: "Due soon", t: "DISN connection approval (IATC) expires 2026-12-20.", p: "/systems/4/prepare#registration" });
  assert.equal(rem("Expired")!.urgency, "Overdue");
});

test("public-facing components agree with the networks", () => {
  assert.match(texts(checks(r({ networks: ["NIPRNet"] }), sys({ publicFacing: 2 }), today)), /amber: 2 inventory components are marked public-facing, but the Internet is not among the system's networks\./);
  assert.doesNotMatch(texts(checks(r({ networks: ["NIPRNet", "Internet (public-facing)"] }), sys({ publicFacing: 2 }), today)), /public-facing, but/);
  assert.doesNotMatch(texts(checks(r({ networks: [] }), sys({ publicFacing: 1 }), today)), /public-facing/, "networks not recorded yet: not asked");
  assert.match(texts(checks(r({ networks: ["Standalone"] }), sys({ publicFacing: 1 }), today)), /Marked standalone, but inventory components are marked public-facing\./);
});

test("records that mean CUI, against a profile that says Unclassified", () => {
  assert.match(texts(checks(r({ classification: "Unclassified" }), sys({ cui: true }), today)), /amber: Required to meet SP 800-171 or CMMC Level 2 or 3, which protect CUI, but the highest classification recorded is Unclassified\./);
  assert.match(texts(checks(r({ classification: "Unclassified" }), sys({ cuiCrypto: 2 }), today)), /amber: 2 cryptographic uses are marked as protecting CUI, but the highest classification recorded is Unclassified\./);
  assert.doesNotMatch(texts(checks(r({ classification: "CUI" }), sys({ cui: true, cuiCrypto: 2 }), today)), /highest classification recorded is Unclassified/);
  assert.doesNotMatch(texts(checks(r({ classification: "" }), sys({ cui: true, cuiCrypto: 2 }), today)), /highest classification recorded/, "not recorded yet: not asked");
});

test("who operates the system", () => {
  assert.equal(inputProblem(r({ operated_by: "Contractor" })), null);
  assert.match(inputProblem(r({ operated_by: "Vendor" }))!, /Unknown operator/);
});

test("a cloud-hosted system without the provider's customer responsibility matrix", () => {
  const cloud = r({ cloud_model: "SaaS", cloud_level: "FedRAMP Moderate" });
  assert.match(texts(checks(cloud, sys({ cloudProviders: 0 }), today)), /amber: Cloud-hosted, but no cloud provider's customer responsibility matrix is recorded/);
  assert.doesNotMatch(texts(checks(cloud, sys({ cloudProviders: 1 }), today)), /responsibility matrix/);
  assert.doesNotMatch(texts(checks(cloud, sys(), today)), /responsibility matrix/, "not counted: not asked");
  assert.doesNotMatch(texts(checks(r(), sys({ cloudProviders: 0 }), today)), /responsibility matrix/, "not cloud-hosted");
});

test("a classified system selects the CNSSI 1253 Classified System Overlay", () => {
  const secret = r({ classification: "Secret", nss: true, networks: ["SIPRNet"] });
  assert.match(texts(checks(secret, sys({ baseline: "cnssi-moderate", classifiedOverlayMissing: 12 }), today)), /amber: A Secret system, but 12 controls of the CNSSI 1253 Classified System Overlay are not selected/);
  assert.doesNotMatch(texts(checks(secret, sys({ baseline: "cnssi-moderate", classifiedOverlayMissing: 0 }), today)), /Classified System Overlay/);
  assert.doesNotMatch(texts(checks(r({ classification: "CUI" }), sys({ classifiedOverlayMissing: 12 }), today)), /Classified System Overlay/, "only classified systems");
});

test("baseline below the system's impact, and FedRAMP baselines against the cloud model", () => {
  assert.match(texts(checks(r(), sys({ impact: "High" }), today)), /red: The system is High impact, but a lower baseline is selected/);
  assert.match(texts(checks(r({ cloud_model: "SaaS" }), sys({ impact: "Moderate", baseline: "fedramp-li-saas" }), today)), /red: The system is Moderate impact/);
  assert.doesNotMatch(texts(checks(r(), sys({ impact: "Low", baseline: "rev4-high" }), today)), /lower baseline/);
  assert.doesNotMatch(texts(checks(r({ nss: true }), sys({ impact: "High", baseline: "cnssi-low" }), today)), /lower baseline/, "CNSSI isn't compared");
  assert.doesNotMatch(texts(checks(r(), sys({ impact: null, baseline: "nist-low" }), today)), /lower baseline/);
  assert.match(texts(checks(r(), sys({ baseline: "fedramp-moderate" }), today)), /amber: A FedRAMP baseline is selected, but no cloud service model/);
  assert.match(texts(checks(r({ cloud_model: "IaaS" }), sys({ impact: "Low", baseline: "fedramp-li-saas" }), today)), /LI-SaaS is for software as a service, but the cloud service model is IaaS/);
  assert.doesNotMatch(texts(checks(r({ cloud_model: "SaaS" }), sys({ impact: "Low", baseline: "fedramp-li-saas" }), today)), /LI-SaaS is for|FedRAMP baseline is selected/);
});

test("FedRAMP 2026 certification profile: vocabulary checked; partial or without a cloud model flagged", () => {
  assert.match(inputProblem(r({ fr_type: "Rev4" }))!, /certification type/);
  assert.match(inputProblem(r({ fr_path: "JAB" }))!, /certification path/);
  assert.match(inputProblem(r({ fr_class: "c" }))!, /certification class/);
  assert.equal(inputProblem(r({ fr_type: "20x", fr_path: "Program", fr_class: "C" })), null);
  assert.match(texts(checks(r({ cloud_model: "SaaS", cloud_level: "FedRAMP Moderate", fr_type: "20x" }), sys(), today)), /amber: The FedRAMP 2026 certification profile is incomplete/);
  assert.match(texts(checks(r({ fr_type: "Rev5", fr_path: "Agency", fr_class: "C" }), sys(), today)), /amber: A FedRAMP certification profile is recorded, but no cloud service model/);
  assert.doesNotMatch(texts(checks(r({ cloud_model: "SaaS", cloud_level: "FedRAMP Moderate", fr_type: "Rev5", fr_path: "Agency", fr_class: "C" }), sys(), today)), /FedRAMP 2026|certification profile/);
});

test("cloud providers in the FedRAMP Marketplace: below the system's impact is red; not authorized or not found amber", () => {
  const t = texts(checks(r({ cloud_model: "IaaS", cloud_level: "FedRAMP High" }), sys({ impact: "High", baseline: "nist-high", cloudProviders: 3, marketplace: [
    { name: "A", state: "Below impact", text: "authorized at Moderate, below this High system." },
    { name: "B", state: "Not found", text: "FR1 isn't in the loaded Marketplace data." },
    { name: "C", state: "Authorized", text: "ok" }, { name: "D", state: "No FedRAMP ID", text: "" }] }), today));
  assert.match(t, /red: Cloud provider A: authorized at Moderate/);
  assert.match(t, /amber: Cloud provider B: FR1 isn't in the loaded/);
  assert.doesNotMatch(t, /Cloud provider [CD]/);
});
