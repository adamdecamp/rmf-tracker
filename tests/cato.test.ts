import { test } from "node:test";
import assert from "node:assert/strict";
import { catoChecks, catoSummary, AREAS, type CatoFacts } from "../src/lib/cato-core.ts";

const ready: CatoFacts = {
  posture: {
    atoStatus: "ATO", atoDays: 400, controls: 300, assessPct: 100, overdueAssessments: 0, poamOpen: 4, poamHigh: 0, poamLate: 0, poamOver180: 0,
    cat1: 0, cat2: 2, cat3: 5, vulnOverdue: 0, scanHosts: 20, credentialedPct: 100, staleHosts: 0, reviewsOverdue: 0,
    incidentReportsOverdue: 0, riskAcceptancesExpired: 0, riskReviewsOverdue: 0, kevOpen: 1, kevOverdue: 0, prohibitedSources: 0, sbomSevereOpen: 0, sbomStale: 0,
    changesEmergencyOverdue: 0, changesReauth: 0, hwNoAgent: 0, unmanagedHosts: 0, maintNoMfa: 0,
  },
  strategy: true, lastReport: { month: "2026-10", acknowledged: true }, month: "2026-11", cssp: "Current", dod: true, sboms: 3, changes: 6, maintRecords: 4,
};
const by = (f: CatoFacts) => Object.fromEntries(catoChecks(f).map((c) => [c.id, `${c.status} | ${c.detail}`]));
const P = (o: Partial<CatoFacts["posture"]>) => ({ ...ready, posture: { ...ready.posture, ...o } });

test("a system with current records passes every indicator, grouped by the three competencies", () => {
  const cs = catoChecks(ready);
  assert.deepEqual(cs.filter((c) => c.status !== "pass").map((c) => c.id), []);
  assert.deepEqual([...new Set(cs.map((c) => c.area))], [...AREAS]);
  assert.equal(by(ready).scans, "pass | 20 hosts scanned within 30 days, all with credentials.");
  assert.equal(by(ready).kev, "pass | 1 open KEV finding, none past due.");
  assert.deepEqual(catoSummary(cs).areas.map((a) => `${a.pass}/${a.of}`), ["8/8", "7/7", "4/4"]);
});

test("continuous monitoring gaps", () => {
  assert.equal(by(P({ atoStatus: "ATO with Conditions", atoDays: 30 })).ato, "warn | ATO with conditions, 30 days left; close out the conditions.");
  assert.equal(by(P({ atoStatus: "ATO", atoDays: -3 })).ato, "fail | The ATO expired 3 days ago; continuous authorization starts from a current ATO.");
  assert.equal(by(P({ atoStatus: "IATT", atoDays: 60 })).ato, "fail | The authorization status is IATT; continuous authorization starts from a current ATO.");
  assert.equal(by({ ...ready, strategy: false }).strategy, "fail | No continuous monitoring strategy is recorded.");
  assert.equal(by({ ...ready, lastReport: null }).reports, "fail | No monthly continuous monitoring report has been submitted.");
  assert.equal(by({ ...ready, lastReport: { month: "2026-08", acknowledged: true } }).reports, "warn | The last report was for 2026-08; 2026-10 has not been submitted.");
  assert.equal(by({ ...ready, lastReport: { month: "2026-11", acknowledged: false } }).reports, "warn | The 2026-11 report awaits the AO's acknowledgment.");
  assert.equal(by({ ...ready, month: "2027-01", lastReport: { month: "2026-12", acknowledged: true } }).reports.split(" | ")[0], "pass", "January looks back to December");
  assert.equal(by(P({ scanHosts: 0 })).scans, "fail | No vulnerability scan results are imported.");
  assert.equal(by(P({ staleHosts: 2, credentialedPct: 85 })).scans, "warn | 2 hosts not scanned in 30 days; 85% of hosts scanned with credentials.");
  assert.equal(by(P({ overdueAssessments: 1 })).assessments, "warn | 1 control past its reassessment date.");
  assert.equal(by(P({ poamLate: 3 })).poam, "warn | 3 items past their scheduled completion.");
  assert.equal(by(P({ riskReviewsOverdue: 1 })).risk, "warn | 1 risk review overdue.");
});

test("active cyber defense and supply chain gaps", () => {
  assert.equal(by({ ...ready, cssp: "None" }).cssp, "fail | No CSSP alignment is recorded.");
  assert.equal(by({ ...ready, dod: false, cssp: "None" }).cssp, "na | Not a DoD system.");
  assert.equal(by(P({ incidentReportsOverdue: 1 })).incidents, "fail | 1 incident report past its deadline.");
  assert.equal(by(P({ kevOverdue: 2 })).kev, "fail | 2 findings past the KEV due date.");
  assert.equal(by(P({ hwNoAgent: undefined })).endpoint, "na | No endpoint security tool data.");
  assert.equal(by(P({ hwNoAgent: 4 })).endpoint, "warn | 4 hardware components without a current endpoint agent report.");
  assert.equal(by({ ...ready, sboms: 0 }).sbom, "warn | No SBOM is imported.");
  assert.equal(by(P({ sbomStale: 1 })).sbom, "warn | 1 SBOM more than 180 days old.");
  assert.equal(by(P({ prohibitedSources: 1 })).prohibited, "fail | 1 component from a prohibited source.");
  assert.equal(by(P({ changesEmergencyOverdue: 1, changesReauth: 2 })).change, "warn | 1 emergency change awaiting approval past the deadline; 2 changes needing a reauthorization decision.");
  assert.equal(by({ ...ready, changes: 0 }).change.split(" | ")[0], "warn");
  const s = catoSummary(catoChecks({ ...P({ kevOverdue: 1, hwNoAgent: undefined }), dod: false }));
  assert.deepEqual({ pass: s.pass, warn: s.warn, fail: s.fail, na: s.na }, { pass: 16, warn: 0, fail: 1, na: 2 });
  assert.deepEqual(s.areas.map((a) => `${a.pass}/${a.of} fail ${a.fail}`), ["8/8 fail 0", "4/5 fail 1", "4/4 fail 0"]);
  assert.equal(by(P({ maintNoMfa: 2 }))["maint-mfa"], "fail | 2 nonlocal sessions in the last 90 days without multifactor authentication.");
  assert.equal(by({ ...ready, maintRecords: 0 })["maint-mfa"], "na | No maintenance log is kept.");
});
