import { test } from "node:test";
import assert from "node:assert/strict";
import { monthBounds, monthsBack, monthLabel, trend, concerns, MONTH_RE, POSTURE_ROWS, type Posture } from "../src/lib/conmon-core.ts";

const base: Posture = { atoStatus: "ATO", atoDays: 400, controls: 300, assessPct: 80, overdueAssessments: 0, poamOpen: 10, poamHigh: 2, poamLate: 0, poamOver180: 0, cat1: 0, cat2: 5, cat3: 9, vulnOverdue: 0, scanHosts: 20, credentialedPct: 100, staleHosts: 0, reviewsOverdue: 0 };

test("months", () => {
  assert.deepEqual(monthBounds("2026-11"), { start: "2026-11-01", end: "2026-12-01" });
  assert.deepEqual(monthBounds("2026-12"), { start: "2026-12-01", end: "2027-01-01" });
  assert.deepEqual(monthsBack("2026-02", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.equal(monthLabel("2026-11"), "November 2026");
  assert.ok(MONTH_RE.test("2026-09") && !MONTH_RE.test("2026-13") && !MONTH_RE.test("2026-9"));
});

test("trend direction and whether it is good", () => {
  assert.deepEqual(trend(base, { ...base, poamOpen: 7 }, "poamOpen"), { dir: "down", good: true, delta: -3 });
  assert.deepEqual(trend(base, { ...base, assessPct: 85 }, "assessPct"), { dir: "up", good: true, delta: 5 });
  assert.deepEqual(trend(base, { ...base, cat1: 2 }, "cat1"), { dir: "up", good: false, delta: 2 });
  assert.equal(trend(null, base, "cat1").dir, "new");
  assert.equal(trend(base, base, "cat1").dir, "same");
});

test("concerns for the AO", () => {
  assert.deepEqual(concerns(base), []);
  const c = concerns({ ...base, atoDays: 60, cat1: 1, vulnOverdue: 3, staleHosts: 2, credentialedPct: 70, poamOver180: 1 });
  assert.deepEqual(c.map((x) => x.level), ["red", "red", "red", "amber", "amber", "amber"]);
  assert.equal(c[0].text, "Authorization expires in 60 days");
  assert.equal(c[1].text, "3 vulnerabilities past remediation date");
  assert.match(concerns({ ...base, scanHosts: 0 })[0].text, /No current vulnerability scan/);
});

test("security tool concerns for the AO", () => {
  assert.deepEqual(concerns({ ...base, toolCat1Open: 0, toolOverdue: 0, toolKevOverdue: 0, alertsUntriaged: 0, connectorsFailing: 0, unmanagedHosts: 0, hwNoVulnScan: 0 }), [], "zero measures raise nothing");
  const c = concerns({ ...base, toolCat1Open: 2, toolOverdue: 1, toolKevOverdue: 1, alertsUntriaged: 3, connectorsFailing: 1, unmanagedHosts: 4, hwNoVulnScan: 2, hwNoAgent: 1 });
  assert.deepEqual(c.filter((x) => x.level === "red").map((x) => x.text), [
    "1 known exploited vulnerability from security tools past the BOD 22-01 due date",
    "1 security tool connector is failing, so tool data may be out of date",
    "2 open CAT I findings from security tools",
    "1 security tool finding past due",
  ]);
  assert.deepEqual(c.filter((x) => x.level === "amber").map((x) => x.text), [
    "4 hosts seen by scans or security tools but not in the inventory (CM-8(3))",
    "2 inventoried hosts with no vulnerability scan in 30 days",
    "1 inventoried host with no endpoint agent seen in 30 days",
    "3 high or critical alerts open more than a day, neither escalated nor closed",
  ]);
  assert.deepEqual(trend({ ...base, toolCat1Open: 4 }, { ...base, toolCat1Open: 2 }, "toolCat1Open"), { dir: "down", good: true, delta: -2 });
});

test("cryptographic inventory concerns for the AO", () => {
  assert.deepEqual(concerns({ ...base, cryptoCui: 0, cryptoRevoked: 0, cryptoLapsed: 0, cryptoPqOverdue: 0 }), []);
  assert.deepEqual(concerns({ ...base, cryptoCui: 1, cryptoRevoked: 2, cryptoLapsed: 1, cryptoPqOverdue: 2 }).map((c) => `${c.level} | ${c.text}`), [
    "red | 1 cryptographic use protects CUI without FIPS-validated cryptography (SC-13, 3.13.11)",
    "red | 2 cryptographic modules with a revoked CMVP certificate",
    "amber | 1 cryptographic module on the CMVP Historical list or past sunset",
    "amber | 2 post-quantum migrations past the planned date",
  ]);
});

test("security directive concerns for the AO (SI-5)", () => {
  assert.deepEqual(concerns({ ...base, directivesOverdue: 0, directivesNotMet: 0 }), []);
  assert.deepEqual(concerns({ ...base, directivesOverdue: 2, directivesNotMet: 1 }).map((c) => `${c.level} | ${c.text}`), [
    "red | 2 security directive responses overdue or not acknowledged (SI-5)",
    "amber | 1 security directive reported not met (SI-5)",
  ]);
});

test("IA product concerns: act now where NIAP evaluation is required, watch where recommended", () => {
  assert.deepEqual(concerns({ ...base, iaNotMet: 0, iaRequired: 1 }), []);
  assert.deepEqual(concerns({ ...base, iaNotMet: 2, iaRequired: 1 }).map((c) => `${c.level} | ${c.text}`), ["red | 2 IA products not meeting SA-4(7) NIAP evaluation (CNSSP 11)"]);
  assert.deepEqual(concerns({ ...base, iaNotMet: 1, iaRequired: 0 }).map((c) => `${c.level} | ${c.text}`), ["amber | 1 IA product not meeting SA-4(7) NIAP evaluation"]);
});

test("SBOMs over 180 days old are a concern to watch (SR-4)", () => {
  assert.deepEqual(concerns({ ...base, sbomStale: 0 }), []);
  assert.deepEqual(concerns({ ...base, sbomStale: 2 }).map((c) => `${c.level} | ${c.text}`), ["amber | 2 SBOMs more than 180 days old (SR-4)"]);
});

test("an expired or expiring DISN connection approval is a concern", () => {
  assert.deepEqual(concerns({ ...base, connectionExpired: 0, connectionExpiring: 0 }), []);
  assert.deepEqual(concerns({ ...base, connectionExpired: 1 }).map((c) => `${c.level} | ${c.text}`), ["red | DISN connection approval (ATC or IATC) expired"]);
  assert.deepEqual(concerns({ ...base, connectionExpiring: 1 }).map((c) => `${c.level} | ${c.text}`), ["amber | DISN connection approval (ATC or IATC) expires within 90 days"]);
});

test("maintenance records: remote sessions without MFA act now, other gaps are watched", () => {
  assert.deepEqual(concerns({ ...base, maintAttention: 0, maintNoMfa: 0 }), []);
  assert.deepEqual(concerns({ ...base, maintAttention: 3, maintNoMfa: 1 }).map((c) => `${c.level} | ${c.text}`),
    ["red | 1 nonlocal maintenance session in the last 90 days without multifactor authentication (MA-4c)", "amber | 3 maintenance records need attention (MA-2, MA-5)"]);
  assert.deepEqual(concerns({ ...base, maintAttention: 1 }).map((c) => c.text), ["1 maintenance record needs attention (MA-2, MA-5)"]);
});

test("certificate, facility and personnel concerns (counts only)", () => {
  assert.deepEqual(concerns({ ...base, certExpired: 0, certExpiring: 0, facilityProblems: 0, facilityReviewsDue: 0, notCleared: 0, disabledRoles: 0 }), []);
  assert.deepEqual(concerns({ ...base, certExpired: 1, certExpiring: 2, facilityProblems: 1, facilityReviewsDue: 1, notCleared: 3, disabledRoles: 2 }).map((c) => `${c.level} | ${c.text}`), [
    "red | 1 PKI certificate expired (SC-17)",
    "red | 1 facility problem for a classified system (PE-3)",
    "red | 3 role holders not cleared for the system (PS-3, PS-6)",
    "amber | 2 PKI certificates expiring within 60 days",
    "amber | 1 facility approval review due within 90 days",
    "amber | 2 roles held by disabled accounts (PS-4)",
  ]);
});

test("POA&M risk acceptance and remediation timeline concerns for the AO", () => {
  assert.deepEqual(concerns({ ...base, poamAcceptExpired: 0, poamAcceptNoExpiry: 0, poamBeyondTimeline: 0 }), []);
  assert.deepEqual(concerns({ ...base, poamAcceptExpired: 1, poamAcceptNoExpiry: 2, poamBeyondTimeline: 3 }).map((c) => `${c.level} | ${c.text}`), [
    "red | 1 POA&M risk acceptance expired",
    "amber | 2 POA&M risk acceptances with no expiry date",
    "amber | 3 open POA&M items scheduled beyond the remediation timeline",
  ]);
});

test("implementation plan concerns for the AO", () => {
  assert.deepEqual(concerns({ ...base, implLate: 2, implNoDate: 1 }).map((c) => `${c.level} | ${c.text}`), [
    "amber | 2 controls past the planned implementation date",
    "amber | 1 control not yet implemented with no planned date",
  ]);
});

test("assessments behind plan are amber", () => {
  assert.deepEqual(concerns({ ...base, assessLate: 2 }).map((c) => `${c.level} | ${c.text}`), ["amber | 2 assessments behind plan or completed with gaps"]);
});

test("Satisfied controls without current evidence are amber", () => {
  assert.deepEqual(concerns({ ...base, evidenceGaps: 1 }).map((c) => `${c.level} | ${c.text}`), ["amber | 1 control assessed Satisfied without current evidence"]);
});

test("work needing a new owner is amber", () => {
  assert.deepEqual(concerns({ ...base, ownerGaps: 2 }).map((c) => `${c.level} | ${c.text}`), ["amber | 2 POA&M items or controls needing a new owner"]);
});

test("open POA&M items with an overdue milestone are amber", () => {
  assert.deepEqual(concerns({ ...base, poamMsOverdue: 1 }).map((c) => `${c.level} | ${c.text}`), ["amber | 1 open POA&M item with an overdue milestone"]);
});

test("findings off the POA&M are red, regressions amber", () => {
  assert.deepEqual(concerns({ ...base, otsUntracked: 2, regressions: 1 }).map((c) => `${c.level} | ${c.text}`), ["red | 2 controls assessed Other Than Satisfied with no open POA&M item", "amber | 1 control assessed Satisfied before now Other Than Satisfied"]);
});

test("inherited control concerns for the AO", () => {
  assert.deepEqual(concerns({ ...base, inheritProblems: 3 }).map((c) => `${c.level} | ${c.text}`), ["amber | 3 inherited controls have a problem at the common control provider"]);
});

test("authorization conditions, interconnection, STIG, PPSM and privacy concerns", () => {
  const zero = { conditionsOverdue: 0, conditionsSoon: 0, icNoAgreement: 0, icRenewal: 0, stigCat1: 0, stigNotReviewed: 0, ppsmUndeclared: 0, ppsmRed: 0, privacyNotApproved: 0, privacyReviewOverdue: 0 };
  assert.deepEqual(concerns({ ...base, ...zero }), []);
  assert.deepEqual(concerns({ ...base, conditionsOverdue: 2, conditionsSoon: 1, icNoAgreement: 1, icRenewal: 3, stigCat1: 4, stigNotReviewed: 1, ppsmUndeclared: 2, ppsmRed: 1, privacyNotApproved: 1, privacyReviewOverdue: 0 }).map((c) => `${c.level} | ${c.text}`), [
    "red | 2 conditions of the authorization past due",
    "red | 1 interconnection without a signed, current agreement (CA-3)",
    "red | 4 STIG CAT I rules open (CM-6)",
    "red | Privacy impact assessment required and not approved (E-Government Act, PT-5)",
    "amber | 1 condition of the authorization due within 14 days",
    "amber | 3 interconnection agreements expiring or due for review",
    "amber | 1 STIG rule not yet reviewed",
    "amber | 2 ports seen in scans but not in the PPSM registry (CM-7)",
    "amber | 1 registered port rated Red on the CAL",
  ]);
  assert.deepEqual(concerns({ ...base, privacyReviewOverdue: 1 }).map((c) => c.text), ["Privacy impact assessment past its review date"]);
  for (const k of Object.keys(zero)) assert.ok(POSTURE_ROWS.some((r) => r.key === k), `${k} has a measure row`);
});
