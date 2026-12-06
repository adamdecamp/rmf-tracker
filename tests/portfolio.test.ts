import { test } from "node:test";
import assert from "node:assert/strict";
import { flags, rollup, csvRow, CSV_HEAD, baselineFamily, BASELINE_FAMILIES, type PortfolioRow } from "../src/lib/portfolio-core.ts";

let n = 1;
const row = (o: Partial<PortfolioRow> = {}): PortfolioRow => ({
  id: n++, name: "Sys", acronym: "S", disposed: false, impact: "Moderate", ccp: false, atoStatus: "ATO", atoExpiration: "2029-01-01", atoDays: 700,
  controls: 300, implPct: 80, assessPct: 60, overdueAssessments: 0, poamOpen: 4, poamLate: 0, poamHigh: 1, reviewsTotal: 13, reviewsOverdue: 0,
  privacy: "PIA approved", privacyAttention: false, icActive: 2, icNoAgreement: 0, icRenewal: 0, scanHosts: 10, scanCat1: 0, scanOverdue: 0, scanStale: 0, stigCat1: 0, unsupported: 0, ...o,
});

test("flags: what needs attention, red first", () => {
  assert.deepEqual(flags(row()), [], "healthy system");
  assert.deepEqual(flags(row({ atoDays: -5 })).map((f) => [f.level, f.text]), [["red", "ATO expired 5 day(s) ago"]]);
  assert.equal(flags(row({ atoDays: 60 }))[0].level, "red");
  assert.equal(flags(row({ atoDays: 150 }))[0].level, "amber");
  assert.match(flags(row({ atoStatus: "Not Authorized", atoDays: null }))[0].text, /Not authorized/);
  const f = flags(row({ reviewsOverdue: 3, poamLate: 2, scanOverdue: 4, scanCat1: 1, unsupported: 1 }));
  assert.deepEqual(f.map((x) => x.level), ["red", "red", "amber", "amber"]);
  assert.match(f[1].text, /4 vulnerability\(ies\) past remediation date; 1 CAT I/);
  assert.match(flags(row({ reviewsTotal: 0 }))[0].text, /No recurring tests/);
  assert.deepEqual(flags(row({ disposed: true, atoDays: -400, poamLate: 9 })), [], "decommissioned systems need nothing");
});

test("roll-up and CSV", () => {
  const rows = [row(), row({ atoDays: -10, poamLate: 2, poamOpen: 5 }), row({ atoDays: 45 }), row({ atoStatus: "Not Authorized", atoDays: null }), row({ disposed: true, poamOpen: 50 })];
  const r = rollup(rows);
  assert.deepEqual([r.systems, r.disposed, r.authorized, r.authorizedPct, r.expired, r.expiring90, r.poamOpen, r.poamLate, r.red], [4, 1, 2, 50, 1, 1, 17, 2, 2]);
  const c = csvRow(rows[1]);
  assert.equal(c.length, CSV_HEAD.length);
  assert.match(String(c.at(-1)), /ATO expired 10 day\(s\) ago; 2 POA&M item\(s\) past/);
});

test("cryptographic inventory flags", () => {
  assert.deepEqual(flags(row({ crypto: { cui: 0, revoked: 0, lapsed: 0, pqOverdue: 0 } })), []);
  assert.deepEqual(flags(row({ crypto: { cui: 2, revoked: 1, lapsed: 1, pqOverdue: 3 } })).map((f) => `${f.level} | ${f.text}`), [
    "red | 2 cryptographic use(s) protect CUI without FIPS-validated cryptography",
    "red | 1 cryptographic module(s) with a revoked CMVP certificate",
    "amber | 1 cryptographic module(s) on the CMVP Historical list or past sunset",
    "amber | 3 post-quantum migration(s) past the planned date",
  ]);
});

test("security directive flags (SI-5)", () => {
  assert.deepEqual(flags(row({ directives: { late: 0, notMet: 0 } })), []);
  assert.deepEqual(flags(row({ directives: { late: 2, notMet: 1 } })).map((f) => `${f.level} | ${f.text}`), [
    "red | 2 security directive response(s) overdue or not acknowledged (SI-5)",
    "amber | 1 security directive(s) reported not met (SI-5)",
  ]);
});

test("IA product flags (SA-4(7))", () => {
  assert.deepEqual(flags(row({ ia: { notMet: 0, required: true } })), []);
  assert.deepEqual(flags(row({ ia: { notMet: 2, required: true } })).map((f) => f.level), ["red"]);
  assert.deepEqual(flags(row({ ia: { notMet: 2, required: false } })).map((f) => `${f.level} | ${f.text}`), ["amber | 2 IA product(s) not meeting SA-4(7) NIAP evaluation"]);
});

test("record cross-checks show as watch items", () => {
  const f = flags(row({ recordChecks: ["Pat is both the security control assessor and the ISSO for this system, so the assessments are not independent (CA-2(1))."] }));
  assert.deepEqual(f.map((x) => [x.level, x.text]), [["amber", "Records: Pat is both the security control assessor and the ISSO for this system, so the assessments are not independent (CA-2(1))."]]);
});

test("certificates, facilities and personnel flag the system (counts only)", () => {
  assert.deepEqual(flags(row({ certs: { expired: 0, expiring: 0 }, facilityProblems: 0, personnel: { notCleared: 0, disabledRoles: 0 } })), []);
  assert.deepEqual(flags(row({ certs: { expired: 1, expiring: 2 }, facilityProblems: 1, personnel: { notCleared: 3, disabledRoles: 1 } })).map((f) => `${f.level} | ${f.text}`), [
    "red | 1 PKI certificate(s) expired",
    "red | 1 facility problem(s) for a classified system (PE-3)",
    "red | 3 role holder(s) not cleared for the system (PS-3, PS-6)",
    "amber | 2 PKI certificate(s) expiring within 60 days",
    "amber | 1 role(s) held by disabled accounts (PS-4)",
  ]);
  const c = csvRow(row({ certs: { expired: 1, expiring: 2 }, facilityProblems: 1, personnel: { notCleared: 3, disabledRoles: 1 } }));
  assert.equal(c.length, CSV_HEAD.length);
  const at = (h: string) => c[CSV_HEAD.indexOf(h)];
  assert.deepEqual([at("Certificates Expired"), at("Certificates Expiring"), at("Facility Problems"), at("Role Holders Not Cleared"), at("Roles Held by Disabled Accounts")], [1, 2, 1, 3, 1]);
});

test("baselines: no baseline, controls missing from it, agency frequencies short; the family; the CSV column", () => {
  assert.deepEqual(flags(row({ baseline: undefined })), [], "rows from callers that don't look the baseline up aren't flagged");
  assert.deepEqual(flags(row({ baseline: null })).map((f) => f.text), ["No control baseline selected (S-1)"]);
  assert.deepEqual(flags(row({ baseline: null, atoStatus: "Decommissioned" })).filter((f) => /baseline/.test(f.text)), []);
  const f = flags(row({ baseline: "cms-moderate", baselineName: "CMS ARS 5.2 Moderate", baselineMissing: 3, agencyFreqShort: 12, agencyFreqSource: "CMS ARS 5.2" })).map((x) => [x.level, x.text]);
  assert.deepEqual(f, [["amber", "3 control(s) the baseline selects aren't on the system (Select step)"], ["amber", "12 control(s) assessed less often than CMS ARS 5.2 requires"]]);
  assert.deepEqual(["nist-moderate", "rev4-low", "cnssi-cia", "fedramp-li-saas", "dhs-high", "cms-low", null].map(baselineFamily), ["nist", "rev4", "cnssi", "fedramp", "dhs", "cms", "none"]);
  assert.ok(["nist", "rev4", "cnssi", "fedramp", "dhs", "cms", "none"].every((id) => BASELINE_FAMILIES.some((b) => b.id === id)));
  const r = csvRow(row({ baseline: "dhs-high", baselineName: "DHS 4300A High (Attachment CC)" }));
  assert.equal(r.length, CSV_HEAD.length);
  assert.equal(r[CSV_HEAD.indexOf("Baseline")], "DHS 4300A High (Attachment CC)");
});
