// FedRAMP vulnerability evaluation and reporting: timeframes read from the bundled rules, record status, checks, reductions,
// and which records each report holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { evaluationDays, acceptDays, mitigationDays, vulnStatus, vulnProblem, reduce, activeIn, vdtReport, aviReport, historyReport, vulnDetail, painSeverity, poamMismatch, type Vuln } from "../src/lib/fedramp-ver-core.ts";

const d = JSON.parse(fs.readFileSync("data/fedramp/fedramp-consolidated-rules-2026.11.02.01.json", "utf8"));
const base: Vuln = { id: 1, title: "Outdated TLS library on web tier", detected_at: "2026-11-01 10:00:00", detection_source: "Nessus", evaluated_at: "2026-11-03 10:00:00", irv: 1, lev: 1, pain: 4,
  reductions: [], next_at: null, next_rating: null, accepted: 0, acceptance: "", disposition: "", disposed_at: null, impact: "", supplementary: "", kev_due: null };

test("timeframes come from the bundled rules: evaluation by class, mitigation by class, rating, reachability and exploitability", () => {
  assert.deepEqual((["A", "B", "C", "D"] as const).map((c) => evaluationDays(d, c)), [14, 7, 5, 2]);
  assert.equal(acceptDays(d), 192);
  assert.deepEqual([mitigationDays(d, "C", 5, true, true), mitigationDays(d, "C", 5, false, true), mitigationDays(d, "C", 5, true, false)], [2, 4, 16]);
  assert.deepEqual([mitigationDays(d, "C", 2, true, true), mitigationDays(d, "C", 3, false, true), mitigationDays(d, "C", 4, false, false)], [48, 32, 64]);
  assert.equal(mitigationDays(d, "C", 1, true, true), null, "N1 has no timeframe");
  assert.equal(mitigationDays(d, "C", 0, true, true), null);
});

test("status: evaluation overdue, mitigation overdue, KEV due, must be accepted; accepted and closed records aren't overdue", () => {
  const now = "2026-12-01T00:00:00.000Z";
  const unev = vulnStatus({ ...base, evaluated_at: null, irv: null, lev: null, pain: null }, d, "C", now);
  assert.equal(unev.evaluationDue, "2026-11-06T10:00:00.000Z");
  assert.ok(unev.overdue && /VER-TFR-EVU/.test(unev.why[0]));
  const ev = vulnStatus(base, d, "C", now);
  assert.equal(ev.mitigationDue, "2026-11-07T10:00:00.000Z", "N4 internet-reachable and likely exploitable: 4 days at class C");
  assert.ok(ev.overdue);
  assert.equal(ev.acceptBy, "2027-05-14T10:00:00.000Z", "192 days after evaluation");
  // After a reduction, the next deadline counts from it.
  const red = vulnStatus({ ...base, pain: 2, reductions: [{ at: "2026-11-06T00:00:00.000Z", rating: 2 }] }, d, "C", now);
  assert.equal(red.mitigationDue, "2026-12-24T00:00:00.000Z", "N2: 48 days from the reduction");
  assert.equal(red.overdue, false);
  assert.match(vulnStatus({ ...base, pain: 1, kev_due: "2026-11-20" }, d, "C", now).why.join(" "), /KEV due date 2026-11-20/);
  assert.equal(vulnStatus({ ...base, accepted: 1, acceptance: "x" }, d, "C", now).overdue, false);
  assert.equal(vulnStatus({ ...base, disposition: "Remediated", disposed_at: "2026-11-05" }, d, "C", now).overdue, false);
  const late = vulnStatus({ ...base, pain: 1 }, d, "C", "2027-06-01T00:00:00.000Z");
  assert.ok(late.mustAccept && late.overdue && /VER-TFR-MAV/.test(late.why.join(" ")));
});

test("checks and reductions", () => {
  assert.match(vulnProblem({ ...base, title: " " })!, /Describe/);
  assert.match(vulnProblem({ ...base, irv: null })!, /internet reachability/);
  assert.match(vulnProblem({ ...base, pain: 6 })!, /N0 to N5/);
  assert.match(vulnProblem({ ...base, accepted: 1 })!, /accepted vulnerability/);
  assert.match(vulnProblem({ ...base, evaluated_at: "2026-10-01 00:00:00" })!, /before the detection/);
  assert.match(vulnProblem({ ...base, next_at: "2026-12-10T00:00:00.000Z", next_rating: null })!, /both/);
  assert.match(vulnProblem({ ...base, next_at: "2026-12-10T00:00:00.000Z", next_rating: 4 })!, /lower/);
  assert.equal(vulnProblem(base), null);
  const r = reduce({ ...base, next_at: "x", next_rating: 2 }, 2, "2026-11-06T00:00:00.000Z");
  assert.deepEqual([r.pain, r.reductions, r.next_at, r.next_rating], [2, [{ at: "2026-11-06T00:00:00.000Z", rating: 2 }], null, null]);
  assert.throws(() => reduce(base, 4, "t"), /lowers/);
});

test("reports: detail and accepted records with activity in the period; the history snapshot holds all; detail fields mapped", () => {
  const from = "2026-11-01T00:00:00.000Z", to = "2026-11-30T23:59:59.999Z", now = "2026-12-01T00:00:00.000Z";
  const vs = [base, { ...base, id: 2, accepted: 1, acceptance: "No fix; WAF rule." }, { ...base, id: 3, detected_at: "2026-09-01 00:00:00", evaluated_at: "2026-09-02 00:00:00", disposition: "Remediated", disposed_at: "2026-09-10 00:00:00" },
    { ...base, id: 4, detected_at: "2026-09-01 00:00:00", evaluated_at: "2026-09-02 00:00:00" }].map((v) => ({ v, st: vulnStatus(v, d, "C", now) }));
  assert.deepEqual(vdtReport(vs, from, to, "u").vulnerabilities.map((x) => x.providerTrackingId), ["VULN-1", "VULN-4"], "3 closed before the period; 4 open through it");
  assert.deepEqual(aviReport(vs, from, to, "u").acceptedVulnerabilities.map((x) => [x.vulnerabilityDetail.providerTrackingId, x.acceptanceRationale]), [["VULN-2", "No fix; WAF rule."]]);
  const h = historyReport(vs, now, "u");
  assert.deepEqual([h.activeVulnerabilities.length, h.acceptedVulnerabilities.length], [3, 1]);
  const one = vulnDetail({ ...base, reductions: [{ at: "2026-11-06T00:00:00.000Z", rating: 2 }], pain: 2, next_at: "2026-12-10T00:00:00.000Z", next_rating: 1, impact: "Narrow", supplementary: "WAF in place" }, vs[0].st);
  assert.deepEqual(Object.keys(one), ["providerTrackingId", "detection", "vulnerabilityDescription", "potentialAgencyImpact", "evaluationCompletedAt", "isInternetReachable", "isLikelyExploitable", "currentRating", "projectedNextReduction", "overdueStatus", "supplementaryRiskInformation", "painReductionEvents"]);
  assert.deepEqual(vdtReport(vs, from, to, "u").vulnerabilities[0].overdueStatus.isOverdue, true);
  assert.equal(activeIn({ ...base, detected_at: "2026-12-05 00:00:00", evaluated_at: null }, from, to), false, "detected after the period");
});

test("POA&M items: severity from the N-rating; disagreements on acceptance and closure are named, not fixed", () => {
  assert.deepEqual([null, 0, 1, 2, 3, 4, 5].map(painSeverity), ["Moderate", "Very Low", "Very Low", "Low", "Moderate", "High", "Very High"]);
  assert.match(poamMismatch({ accepted: 1, disposition: "" }, "Open")!, /isn't Risk Accepted/);
  assert.match(poamMismatch({ accepted: 0, disposition: "" }, "Risk Accepted")!, /isn't categorized as an accepted vulnerability/);
  assert.match(poamMismatch({ accepted: 0, disposition: "Remediated" }, "Ongoing")!, /still Ongoing/);
  assert.match(poamMismatch({ accepted: 0, disposition: "" }, "Completed")!, /no final disposition/);
  assert.equal(poamMismatch({ accepted: 0, disposition: "Partially Mitigated" }, "Ongoing"), null, "partly mitigated may still be worked");
  assert.equal(poamMismatch({ accepted: 1, disposition: "" }, "Risk Accepted"), null);
  assert.equal(poamMismatch({ accepted: 0, disposition: "" }, "Open"), null);
});
