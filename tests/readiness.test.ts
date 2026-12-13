import { test } from "node:test";
import assert from "node:assert/strict";
import { checks, summary, type Facts } from "../src/lib/readiness-core.ts";

const ready: Facts = {
  registered: true, categorizationApproved: true, controls: 180, statementsMissing: [], notImplemented: 0, sspApproved: true, conmonStrategy: true,
  sapApproved: true, assessmentsComplete: 1, notAssessed: 0, otsWithoutPoam: [], poamNoDate: 0, poamNoMilestones: 0, poamLate: 0, risks: 4,
  privacy: { started: true, required: false, piaApproved: false }, interconnections: { active: 0, withoutAgreement: 0 },
  contingencyGaps: 0, components: 12, unsupported: 0, scanHosts: 12, staleHosts: 0, stigChecklists: 8, registrationConflicts: 0, reviewsOverdue: 0, dod: false, csspCurrent: false,
};
const by = (f: Facts) => new Map(checks(f).map((c) => [c.id, c]));

test("a complete package is ready", () => {
  const s = summary(checks(ready));
  assert.equal(s.ready, true);
  assert.equal(s.failing.length, 0);
  assert.equal(s.warnings.length, 0);
  assert.equal(s.requiredPass, s.required);
  assert.equal(by(ready).get("pia")!.status, "na");
  assert.equal(by(ready).get("cssp")!.status, "na");
  assert.equal(by(ready).get("agreements")!.status, "na");
});

test("required gaps fail and block", () => {
  const f = { ...ready, sspApproved: false, statementsMissing: ["AC-2", "AC-3"], otsWithoutPoam: ["SI-2"], privacy: { started: true, required: true, piaApproved: false }, assessmentsComplete: 0 };
  const c = by(f);
  assert.equal(c.get("ssp")!.status, "fail");
  assert.match(c.get("statements")!.detail, /2 control\(s\).*AC-2, AC-3/);
  assert.match(c.get("poam-coverage")!.detail, /SI-2/);
  assert.equal(c.get("pia")!.status, "fail");
  assert.match(c.get("assessed")!.detail, /No assessment is marked complete/);
  const s = summary(checks(f));
  assert.equal(s.ready, false);
  assert.deepEqual(s.failing.map((x) => x.id).sort(), ["assessed", "pia", "poam-coverage", "ssp", "statements"]);
});

test("recommended gaps only warn", () => {
  const f = { ...ready, poamNoMilestones: 3, staleHosts: 2, stigChecklists: 0, dod: true, csspCurrent: false, interconnections: { active: 2, withoutAgreement: 1 }, notImplemented: 5 };
  const s = summary(checks(f));
  assert.equal(s.ready, true);
  assert.deepEqual(s.warnings.map((x) => x.id).sort(), ["agreements", "cssp", "implemented", "poam-milestones", "scans", "stigs"]);
});

test("long lists are shortened", () => {
  const ids = Array.from({ length: 12 }, (_, i) => `AC-${i + 1}`);
  assert.match(by({ ...ready, statementsMissing: ids }).get("statements")!.detail, /AC-8 and 4 more/);
});

test("copied statements waiting for review are a warning, and nothing to check when there are none", () => {
  assert.equal(by(ready).get("copied-statements")!.status, "na", "no fact");
  assert.equal(by({ ...ready, statementsCopied: [] }).get("copied-statements")!.status, "na");
  const c = by({ ...ready, statementsCopied: ["AC-2", "AC-3"] }).get("copied-statements")!;
  assert.deepEqual([c.status, c.required, c.path], ["warn", false, "controls?copied=1"]);
  assert.match(c.detail, /^2 statement\(s\) copied from another system or the organization's standard statements have not been reviewed for this system: AC-2, AC-3\./);
  assert.equal(summary(checks({ ...ready, statementsCopied: ["AC-2"] })).ready, true, "a warning does not hold the package");
});

test("role appointments in writing are recommended, not required", () => {
  assert.equal(by(ready).get("appointments")!.status, "na", "no appointment facts");
  assert.equal(by({ ...ready, appointments: { required: 0, missing: [], ended: [] } }).get("appointments")!.status, "na");
  assert.equal(by({ ...ready, appointments: { required: 3, missing: [], ended: [] } }).get("appointments")!.status, "pass");
  const c = by({ ...ready, appointments: { required: 3, missing: ["ISSO Sam Roe"], ended: ["AO Gen Ray"] } }).get("appointments")!;
  assert.deepEqual([c.status, c.detail, c.path], ["warn", "No appointment recorded: ISSO Sam Roe. Appointment ended: AO Gen Ray.", "prepare#roles"]);
  assert.equal(summary(checks({ ...ready, appointments: { required: 3, missing: ["ISSO Sam Roe"], ended: [] } })).ready, true, "a warning does not hold the package");
});

test("cryptography validated is recommended, from the inventory", () => {
  assert.equal(by(ready).get("crypto")!.status, "na");
  assert.equal(by({ ...ready, crypto: { inUse: 0, failing: [] } }).get("crypto")!.status, "na");
  assert.equal(by({ ...ready, crypto: { inUse: 4, failing: [] } }).get("crypto")!.status, "pass");
  const c = by({ ...ready, crypto: { inUse: 4, failing: ["Backup encryption", "Legacy feed"] } }).get("crypto")!;
  assert.deepEqual([c.status, c.detail, c.path], ["warn", "Not FIPS-validated or NSA-approved, or with a revoked certificate: Backup encryption, Legacy feed.", "crypto"]);
});

test("security directives on schedule is recommended (SI-5)", () => {
  assert.equal(by(ready).get("directives")!.status, "na");
  assert.equal(by({ ...ready, directives: { open: 0, late: [], notMet: [] } }).get("directives")!.status, "na");
  const ok = by({ ...ready, directives: { open: 2, late: [], notMet: ["FRAGORD 26-0007"] } }).get("directives")!;
  assert.deepEqual([ok.status, ok.detail], ["pass", "Every one of the 2 open directive(s) is acknowledged and on schedule, or done; reported not met, with a POA&M item: FRAGORD 26-0007."]);
  const late = by({ ...ready, directives: { open: 3, late: ["TASKORD 26-0042"], notMet: [] } }).get("directives")!;
  assert.deepEqual([late.status, late.required, late.path], ["warn", false, "/directives"]);
  assert.match(late.detail, /^Overdue or not acknowledged: TASKORD 26-0042\./);
});

test("IA products NIAP-evaluated is recommended (SA-4(7))", () => {
  assert.equal(by(ready).get("niap")!.status, "na");
  const none = by({ ...ready, ia: { total: 0, failing: [], required: true } }).get("niap")!;
  assert.deepEqual([none.status, none.detail], ["na", "No IA or IA-enabled products listed; NIAP evaluation is required for this system (CNSSP 11, DoDI 8500.01)."]);
  assert.equal(by({ ...ready, ia: { total: 3, failing: [], required: true } }).get("niap")!.status, "pass");
  const bad = by({ ...ready, ia: { total: 3, failing: ["fw01", "vpn01"], required: true } }).get("niap")!;
  assert.deepEqual([bad.status, bad.required, bad.detail, bad.path], ["warn", false, "Not meeting SA-4(7): fw01, vpn01.", "inventory/niap"]);
});

test("assessor independence is a recommended check (CA-2(1))", () => {
  assert.equal(by(ready).get("independence")!.status, "na", "not computed: not asked");
  assert.equal(by({ ...ready, assessorsNotIndependent: [] }).get("independence")!.status, "pass");
  const x = by({ ...ready, assessorsNotIndependent: ["Pat Lee"] }).get("independence")!;
  assert.equal(x.status, "warn");
  assert.equal(x.detail, "Also the system owner, ISSM or ISSO: Pat Lee (CA-2(1)).");
});

test("inherited controls rest on authorized providers (recommended)", () => {
  assert.equal(by(ready).get("inheritance")!.status, "na");
  assert.equal(by({ ...ready, inheritance: { providers: 0, problems: [] } }).get("inheritance")!.status, "na");
  assert.equal(by({ ...ready, inheritance: { providers: 2, problems: [] } }).get("inheritance")!.status, "pass");
  const x = by({ ...ready, inheritance: { providers: 1, problems: ["ECS is not authorized (Not Authorized), but 3 inherited controls come from it."] } }).get("inheritance")!;
  assert.equal(x.status, "warn");
  assert.match(x.detail, /ECS is not authorized/);
});

test("role holders on a classified system are cleared for it (recommended, a count only)", () => {
  assert.equal(by(ready).get("personnel")!.status, "na", "not computed");
  assert.equal(by({ ...ready, personnel: { classified: false, holders: 4, notCleared: 0 } }).get("personnel")!.status, "na", "not classified");
  assert.equal(by({ ...ready, personnel: { classified: true, holders: 0, notCleared: 0 } }).get("personnel")!.status, "na", "no role holders");
  assert.equal(by({ ...ready, personnel: { classified: true, holders: 3, notCleared: 0 } }).get("personnel")!.status, "pass");
  const x = by({ ...ready, personnel: { classified: true, holders: 3, notCleared: 2 } }).get("personnel")!;
  assert.equal(x.status, "warn");
  assert.equal(x.detail, "2 of 3 role holders lack eligibility at the system's level or a signed SF 312. Administrators keep the records under Personnel security.");
  assert.equal(x.path, "prepare#personnel");
});

test("facilities approved for a classified system (recommended)", () => {
  assert.equal(by(ready).get("facilities")!.status, "na");
  assert.equal(by({ ...ready, facilities: { classified: false, problems: [] } }).get("facilities")!.status, "na");
  assert.equal(by({ ...ready, facilities: { classified: true, problems: [] } }).get("facilities")!.status, "pass");
  const x = by({ ...ready, facilities: { classified: true, problems: ["Annex: Approved for Confidential; the system is Secret (PE-3)."] } }).get("facilities")!;
  assert.equal(x.status, "warn");
  assert.equal(x.path, "inventory/facilities");
  assert.match(x.detail, /Annex: Approved for Confidential/);
});

test("no expired certificates in use (recommended)", () => {
  assert.equal(by(ready).get("certificates")!.status, "na");
  assert.equal(by({ ...ready, certificates: { inUse: 0, expired: [] } }).get("certificates")!.status, "na");
  assert.equal(by({ ...ready, certificates: { inUse: 3, expired: [] } }).get("certificates")!.status, "pass");
  const x = by({ ...ready, certificates: { inUse: 3, expired: ["Portal TLS"] } }).get("certificates")!;
  assert.equal(x.status, "warn");
  assert.equal(x.detail, "Expired and still in use: Portal TLS.");
  assert.equal(x.path, "crypto/certificates");
});

test("information types: none recorded, retired ones in use, or adjusted without a rationale warn; never block", () => {
  assert.equal(by(ready).get("info-types")!.status, "na");
  assert.equal(by({ ...ready, infoTypes: { total: 3, retired: [], unjustified: [] } }).get("info-types")!.status, "pass");
  assert.match(by({ ...ready, infoTypes: { total: 0, retired: [], unjustified: [] } }).get("info-types")!.detail, /No information types recorded/);
  const c = by({ ...ready, infoTypes: { total: 2, retired: ["C.2.8.1 Administrative Management"], unjustified: ["C.3.5.8 System and Network Monitoring"] } }).get("info-types")!;
  assert.equal(c.status, "warn");
  assert.match(c.detail, /not in SP 800-60 as named: C\.2\.8\.1 Administrative Management\. Levels adjusted without a rationale: C\.3\.5\.8/);
  assert.equal(summary(checks({ ...ready, infoTypes: { total: 0, retired: [], unjustified: [] } })).ready, true);
});

test("baseline current: missing controls or an unusable baseline warn with what to do; extras pass with a note; never block", () => {
  assert.equal(by(ready).get("baseline-current")!.status, "na");
  const ok = by({ ...ready, baselineDrift: { baseline: "cnssi-cia", missing: [], extra: 0 } }).get("baseline-current")!;
  assert.equal(ok.status, "pass");
  const ex = by({ ...ready, baselineDrift: { baseline: "cnssi-cia", missing: [], extra: 3 } }).get("baseline-current")!;
  assert.equal(ex.status, "pass");
  assert.match(ex.detail, /3 added by a baseline are no longer selected/);
  const miss = by({ ...ready, baselineDrift: { baseline: "cnssi-cia", missing: ["AC-2(1)", "AC-2(2)"], extra: 0 } }).get("baseline-current")!;
  assert.equal(miss.status, "warn");
  assert.match(miss.detail, /not on the system: AC-2\(1\), AC-2\(2\)\. Re-apply the baseline/);
  const err = by({ ...ready, baselineDrift: { baseline: "cnssi-cia", missing: [], extra: 0, error: "Categorize the system first." } }).get("baseline-current")!;
  assert.equal(err.status, "warn");
  assert.match(err.detail, /Categorize the system first/);
  assert.equal(summary(checks({ ...ready, baselineDrift: { baseline: "cnssi-cia", missing: ["AC-2(1)"], extra: 0 } })).ready, true);
});

test("FedRAMP 2026: MUST rules without a response or with an unaccepted reason warn; never block; n/a without a profile", () => {
  assert.equal(by(ready).get("fedramp-2026")!.status, "na");
  assert.equal(by({ ...ready, fedramp2026: { rules: 150, mustUnrecorded: [], notAccepted: [] } }).get("fedramp-2026")!.status, "pass");
  const c = by({ ...ready, fedramp2026: { rules: 150, mustUnrecorded: ["VDR-CSO-DET"], notAccepted: ["AFC-CSO-INB"] } }).get("fedramp-2026")!;
  assert.equal(c.status, "warn");
  assert.match(c.detail, /no response: VDR-CSO-DET\. Recorded as not followed without an accepted reason: AFC-CSO-INB\./);
  assert.equal(summary(checks({ ...ready, fedramp2026: { rules: 1, mustUnrecorded: ["X"], notAccepted: [] } })).ready, true);
});

test("FedRAMP operations: vulnerabilities, change notices, Ongoing Certification Reports and the Package Overview; advisory only", () => {
  for (const id of ["fedramp-ver", "fedramp-scn", "fedramp-ocr", "fedramp-cpo"]) assert.equal(by(ready).get(id)!.status, "na", id);
  const ok = { vulnsOverdue: [], mustAccept: [], withoutRecord: 0, scnOverdue: [], ocrDue: "2027-02-28", ocrOverdue: false, ocrNone: false, cpoGaps: [] };
  for (const id of ["fedramp-ver", "fedramp-scn", "fedramp-ocr", "fedramp-cpo"]) assert.equal(by({ ...ready, fedrampOps: ok }).get(id)!.status, "pass", id);
  assert.match(by({ ...ready, fedrampOps: { ...ok, withoutRecord: 3 } }).get("fedramp-ver")!.detail, /3 current finding\(s\) have no record yet/);
  const bad = by({ ...ready, fedrampOps: { ...ok, vulnsOverdue: ["VULN-1"], mustAccept: ["VULN-2"], scnOverdue: ["change #4 SCN-TRF-NFP"], ocrOverdue: true, cpoGaps: ["a Sales contact"] } });
  assert.match(bad.get("fedramp-ver")!.detail, /Overdue: VULN-1\. .*VER-TFR-MAV\): VULN-2\./);
  assert.match(bad.get("fedramp-scn")!.detail, /change #4 SCN-TRF-NFP/);
  assert.match(bad.get("fedramp-ocr")!.detail, /was due by 2027-02-28/);
  assert.match(bad.get("fedramp-cpo")!.detail, /Missing: a Sales contact\./);
  for (const id of ["fedramp-ver", "fedramp-scn", "fedramp-ocr", "fedramp-cpo"]) assert.equal(bad.get(id)!.status, "warn", id);
  assert.match(by({ ...ready, fedrampOps: { ...ok, ocrNone: true, ocrDue: null } }).get("fedramp-ocr")!.detail, /No Ongoing Certification Report has been sent/);
  assert.equal(summary(checks({ ...ready, fedrampOps: { ...ok, vulnsOverdue: ["VULN-1"], ocrOverdue: true } })).ready, true);
});

test("agency assessment frequencies (CA-7): not applicable, met, or the controls short", () => {
  assert.equal(by(ready).get("agency-frequency")!.status, "na");
  assert.equal(by({ ...ready, agencyFrequency: { source: "CMS ARS 5.2", short: [] } }).get("agency-frequency")!.status, "pass");
  const bad = by({ ...ready, agencyFrequency: { source: "CMS ARS 5.2", short: ["AC-2", "SI-4"] } }).get("agency-frequency")!;
  assert.notEqual(bad.status, "pass");
  assert.match(bad.detail ?? JSON.stringify(bad), /AC-2, SI-4/);
});

test("POA&M risk acceptances current and items within the remediation timeline are recommended", () => {
  assert.equal(by(ready).get("poam-acceptances")!.status, "na");
  assert.equal(by(ready).get("poam-timeline")!.status, "na");
  const ok = by({ ...ready, poamRisk: { expired: [], noExpiry: [], beyond: [] } });
  assert.deepEqual([ok.get("poam-acceptances")!.status, ok.get("poam-timeline")!.status], ["pass", "pass"]);
  const bad = by({ ...ready, poamRisk: { expired: ["#3 Legacy TLS"], noExpiry: ["#5 Shared account"], beyond: ["#7 Patch lag"] } });
  const a = bad.get("poam-acceptances")!, t = bad.get("poam-timeline")!;
  assert.deepEqual([a.status, a.required, a.path], ["warn", false, "poam?show=all"]);
  assert.equal(a.detail, "Expired: #3 Legacy TLS. No expiry: #5 Shared account. The AO renews each acceptance or the item returns to remediation.");
  assert.equal(t.status, "warn");
  assert.match(t.detail, /^1 open item\(s\) are scheduled beyond the remediation timeline: #7 Patch lag\./);
  assert.equal(summary(checks({ ...ready, poamRisk: { expired: ["#3 x"], noExpiry: [], beyond: [] } })).failing.length, 0, "never blocks the package");
});

test("implementation plan dates are recommended", () => {
  assert.equal(by(ready).get("impl-plan")!.status, "na");
  assert.equal(by({ ...ready, implPlan: { late: [], noDate: [] } }).get("impl-plan")!.status, "pass");
  const c = by({ ...ready, implPlan: { late: ["AC-2"], noDate: ["SC-7", "SI-4"] } }).get("impl-plan")!;
  assert.deepEqual([c.status, c.required, c.detail, c.path], ["warn", false, "Past the planned date: AC-2. No planned date: SC-7, SI-4.", "controls?plan=late"]);
});

test("inherited controls sound at the provider is recommended", () => {
  assert.equal(by(ready).get("inherited-controls")!.status, "na");
  assert.equal(by({ ...ready, inherit: { inherited: 0, problems: [] } }).get("inherited-controls")!.status, "na");
  assert.equal(by({ ...ready, inherit: { inherited: 12, problems: [] } }).get("inherited-controls")!.status, "pass");
  const c = by({ ...ready, inherit: { inherited: 12, problems: ["1 inherited control is no longer offered by the provider (SC-7 from CCP)"] } }).get("inherited-controls")!;
  assert.deepEqual([c.status, c.required, c.path], ["warn", false, "controls?inherit=problem"]);
  assert.match(c.detail, /^1 inherited control is no longer offered.*\. Work it out with the provider/);
});

test("evidence behind Satisfied controls is recommended", () => {
  assert.equal(by(ready).get("control-evidence")!.status, "na");
  assert.equal(by({ ...ready, evidence: { satisfied: 0, lines: [] } }).get("control-evidence")!.status, "na");
  assert.equal(by({ ...ready, evidence: { satisfied: 40, lines: [] } }).get("control-evidence")!.status, "pass");
  const c = by({ ...ready, evidence: { satisfied: 40, lines: ["1 control assessed Satisfied has no linked artifact and no evidence recorded with the result (AC-2)"] } }).get("control-evidence")!;
  assert.deepEqual([c.status, c.required], ["warn", false]);
  assert.match(c.detail, /\(AC-2\)\. Link the evidence on the control page/);
});
