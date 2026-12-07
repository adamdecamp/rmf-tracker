import { test } from "node:test";
import assert from "node:assert/strict";
import { metrics, snapshotOf, delta, pct, csv, integFindingFacts, type SysFacts, type IntegFacts } from "../src/lib/metrics-core.ts";

const base: SysFacts = {
  impact: "Moderate", authorized: true, atoDays: 400, notAuthorized: false, hva: false, nss: false, cloud: false, fisma: true,
  assessedWithinYear: true, conmonStrategy: true, reviewsCurrent: true, scanned: true, scansCurrent: true, piaRequired: false, piaApproved: false, cpTestedWithinYear: true,
  cat1Open: 0, kevOverdue: 0, vulnOverdue: 0, poamOpen: 4, poamLate: 1, incidents12mo: 1, incidentsOpen: 0, incidentReportsOverdue: 0, icActive: 2, icCurrent: 2,
};
const s = (o: Partial<SysFacts>): SysFacts => ({ ...base, ...o });
const xs = [
  s({}),
  s({ impact: "High", hva: true, authorized: false, atoDays: -10, piaRequired: true, piaApproved: true, kevOverdue: 2, vulnOverdue: 3, cat1Open: 5, scansCurrent: false, icActive: 1, icCurrent: 0 }),
  s({ impact: null, authorized: false, atoDays: null, notAuthorized: true, scanned: false, scansCurrent: false, assessedWithinYear: false, cpTestedWithinYear: false, poamOpen: 0, poamLate: 0 }),
  s({ impact: "High", atoDays: 45, nss: true, cloud: true, poamUnownedHigh: 2, ownerOrphaned: 3 }),
];
const flat = (gs: ReturnType<typeof metrics>) => new Map(gs.flatMap((g) => g.metrics).map((m) => [m.key, m]));

test("rolling up", () => {
  const m = flat(metrics(xs));
  assert.equal(m.get("systems")!.value, 4);
  assert.deepEqual([m.get("authorized")!.value, m.get("authorized")!.of], [2, 4]);
  assert.deepEqual([m.get("authorized_high")!.value, m.get("authorized_high")!.of], [1, 2]);
  assert.deepEqual([m.get("authorized_hva")!.value, m.get("authorized_hva")!.of], [0, 1]);
  assert.equal(m.get("expiring90")!.value, 1);
  assert.equal(m.get("expired")!.value, 1);
  assert.equal(m.get("not_authorized")!.value, 1);
  assert.equal(m.get("uncategorized")!.value, 1);
  assert.deepEqual([m.get("scans_current")!.value, m.get("scans_current")!.of], [2, 3]);
  assert.equal(m.get("not_scanned")!.value, 1);
  assert.deepEqual([m.get("pia_approved")!.value, m.get("pia_approved")!.of], [1, 1]);
  assert.deepEqual([m.get("ic_current")!.value, m.get("ic_current")!.of], [6, 7]);
  assert.equal(m.get("kev_overdue")!.value, 2);
  assert.deepEqual([m.get("poam_late")!.value, m.get("poam_late")!.of], [3, 12]);
  assert.deepEqual([m.get("poam_unowned_high")!.value, m.get("owner_orphaned")!.value], [2, 3]);
  assert.equal(pct(m.get("authorized")!), 50);
  assert.equal(pct(m.get("ic_current")!), 85.7);
});

test("comparing with a snapshot", () => {
  const before = snapshotOf(metrics(xs.slice(0, 3)));
  const m = flat(metrics(xs));
  assert.deepEqual(delta(m.get("authorized")!, before.authorized), { d: 16.7, unit: "pts", good: true });
  assert.deepEqual(delta(m.get("systems")!, before.systems), { d: 1, unit: "", good: null });
  assert.deepEqual(delta(m.get("kev_overdue")!, before.kev_overdue), { d: 0, unit: "", good: null });
  assert.equal(delta(m.get("systems")!, undefined), null);
  assert.equal(delta({ key: "x", label: "x", value: 0, of: 0 }, { value: 0, of: 0 }), null);
});

test("CSV", () => {
  const rows = csv(metrics(xs), "2026-11-28", snapshotOf(metrics(xs.slice(0, 3))));
  assert.deepEqual(rows[0], ["Group", "Metric", "Value", "Of", "Percent", "As of", "Change since snapshot"]);
  const auth = rows.find((r) => r[1] === "Current authorization (ATO, ATO with conditions or IATT)")!;
  assert.deepEqual(auth.slice(2), [2, 4, 50, "2026-11-28", "up 16.7 pts"]);
});

test("security tool findings: open, overdue, KEV and time to remediate", () => {
  const f = (o: Record<string, unknown>) => ({ type: "vulnerability", severity: "medium", status: "Open", kev: 0, due_date: null, first_seen: "2026-01-01T00:00:00Z", verified_at: null, ...o });
  const r = integFindingFacts([
    f({ severity: "critical", kev: 1, due_date: "2026-11-01" }),
    f({ severity: "high", due_date: "2026-12-31" }),
    f({ type: "configuration", due_date: "2026-11-27" }),
    f({ type: "alert", severity: "critical", due_date: "2026-01-02" }),
    f({ status: "Exception", due_date: "2026-01-02" }),
    f({ status: "Closed - verified", severity: "high", first_seen: "2026-10-01", verified_at: "2026-10-31 12:00:00" }),
    f({ status: "Closed - verified", first_seen: "2026-09-01T00:00:00Z", verified_at: "2026-09-11T00:00:00Z" }),
    f({ status: "Closed - verified", first_seen: "2024-01-01", verified_at: "2025-01-01" }),
  ], "2026-11-28");
  assert.deepEqual(r, { open: 3, catIOpen: 2, overdue: 2, kevOverdue: 1, closedCount: 2, closedDays: 40, catIClosedCount: 1, catIClosedDays: 30 });
});

test("the security tool group appears only with tool data or hardware, and sums coverage across systems", () => {
  assert.ok(!metrics(xs).some((g) => g.title === "Security tool findings and coverage"));
  const i = (o: Partial<IntegFacts>): IntegFacts => ({ connected: true, open: 0, catIOpen: 0, overdue: 0, kevOverdue: 0, closedCount: 0, closedDays: 0, catIClosedCount: 0, catIClosedDays: 0, hardware: 0, vulnCovered: 0, agentCovered: 0, unmanaged: 0, connectorsFailing: 0, ...o });
  const m = flat(metrics([
    s({ integ: i({ open: 4, catIOpen: 1, overdue: 2, kevOverdue: 1, closedCount: 2, closedDays: 40, catIClosedCount: 1, catIClosedDays: 30, hardware: 3, vulnCovered: 3, agentCovered: 1, unmanaged: 2, connectorsFailing: 1 }) }),
    s({ integ: i({ connected: false, hardware: 2, vulnCovered: 1 }) }),
    s({}),
  ]));
  assert.deepEqual([m.get("integ_systems")!.value, m.get("integ_systems")!.of], [1, 3]);
  assert.deepEqual([m.get("integ_overdue")!.value, m.get("integ_overdue")!.of], [2, 4]);
  assert.equal(m.get("integ_mttr")!.value, 20);
  assert.equal(m.get("integ_mttr_cat1")!.value, 30);
  assert.deepEqual([m.get("integ_vuln_covered")!.value, m.get("integ_vuln_covered")!.of], [4, 5], "coverage counts systems without connectors too");
  assert.deepEqual([m.get("integ_full_scan")!.value, m.get("integ_full_scan")!.of], [1, 2]);
  assert.equal(m.get("integ_unmanaged")!.value, 2);
  assert.equal(m.get("integ_connectors_failing")!.value, 1);
});

test("required frameworks appear once a system has any", () => {
  assert.ok(!metrics(xs).some((g) => /Required frameworks/.test(g.title)));
  const fw = (o: Partial<NonNullable<SysFacts["fw"]>>) => ({ required: 2, met: 2, conditional: 0, cmmc: true, affirmDue: 0, planNeeded: true, planCurrent: true, scopeGaps: 0, ...o });
  const m = flat(metrics([
    s({ fw: fw({}) }),
    s({ fw: fw({ met: 1, conditional: 1, affirmDue: 1, planCurrent: false, scopeGaps: 3 }) }),
    s({ fw: fw({ required: 1, met: 0, cmmc: false, planNeeded: true, planCurrent: false }) }),
    s({}),
  ]));
  assert.deepEqual([m.get("fw_systems")!.value, m.get("fw_systems")!.of], [3, 4]);
  assert.deepEqual([m.get("fw_met")!.value, m.get("fw_met")!.of], [3, 5]);
  assert.deepEqual([m.get("fw_systems_met")!.value, m.get("fw_systems_met")!.of], [1, 3]);
  assert.equal(m.get("fw_conditional")!.value, 1);
  assert.equal(m.get("fw_affirm_due")!.value, 1);
  assert.deepEqual([m.get("fw_plans_current")!.value, m.get("fw_plans_current")!.of], [1, 3]);
  assert.deepEqual([m.get("fw_scope_gaps")!.value, m.get("fw_scope_gaps")!.of], [1, 2]);
});

test("cryptography appears once a system has an inventory", async () => {
  assert.ok(!metrics(xs).some((g) => /Cryptography/.test(g.title)));
  const cf = (o: Partial<NonNullable<SysFacts["crypto"]>>) => ({ uses: 4, validated: 3, cui: 2, cuiNotValidated: 1, lapsed: 1, vulnerable: 2, vulnerablePlanned: 1, ...o });
  const m = flat(metrics([s({ crypto: cf({}) }), s({ crypto: cf({ uses: 1, validated: 1, cui: 0, cuiNotValidated: 0, lapsed: 0, vulnerable: 1, vulnerablePlanned: 1 }) }), s({ crypto: cf({ uses: 0 }) }), s({})]));
  assert.deepEqual([m.get("crypto_systems")!.value, m.get("crypto_systems")!.of], [2, 4]);
  assert.deepEqual([m.get("crypto_validated")!.value, m.get("crypto_validated")!.of], [4, 5]);
  assert.deepEqual([m.get("crypto_cui_unvalidated")!.value, m.get("crypto_cui_unvalidated")!.of], [1, 2]);
  assert.equal(m.get("crypto_lapsed")!.value, 1);
  assert.deepEqual([m.get("crypto_vulnerable")!.value, m.get("crypto_vulnerable")!.of], [3, 5]);
  assert.deepEqual([m.get("crypto_pq_planned")!.value, m.get("crypto_pq_planned")!.of], [2, 3]);
  const { cryptoMetricFacts } = await import("../src/lib/crypto-core.ts");
  const item = (o: Record<string, unknown>) => ({ id: 1, component_id: null, name: "x", use: "Data in transit", protects_cui: 0, algorithms: "AES-256", module: "", vendor: "", validation: "FIPS 140-3", cmvp_cert: "1", cert_status: "Active", sunset_date: null, quantum: "", pq_plan: "", pq_target: null, status: "In use", notes: "", ...o });
  assert.deepEqual(cryptoMetricFacts([item({}), item({ protects_cui: 1, validation: "Not validated", algorithms: "RSA-2048" }), item({ validation: "FIPS 140-2", cert_status: "Historical" }), item({ validation: "NSA-approved", algorithms: "TLS 1.2", pq_plan: "plan" }), item({ status: "Retired", validation: "Unknown" })], "2026-11-29"),
    { uses: 4, validated: 3, cui: 1, cuiNotValidated: 1, lapsed: 1, vulnerable: 2, vulnerablePlanned: 1 });
});

test("security directives appear once a system has one (SI-5)", () => {
  assert.ok(!metrics(xs).some((g) => /directives/.test(g.title)));
  assert.ok(!metrics([s({ dir: { open: 0, done: 0, late: 0, notMet: 0, finished: 0, onTime: 0 } })]).some((g) => /directives/.test(g.title)), "nothing recorded: no group");
  const m = flat(metrics([s({ dir: { open: 3, done: 1, late: 1, notMet: 1, finished: 4, onTime: 3 } }), s({ dir: { open: 0, done: 0, late: 0, notMet: 0, finished: 2, onTime: 1 } }), s({})]));
  assert.deepEqual([m.get("dir_systems")!.value, m.get("dir_systems")!.of], [1, 3]);
  assert.deepEqual([m.get("dir_done")!.value, m.get("dir_done")!.of], [1, 3]);
  assert.deepEqual([m.get("dir_late")!.value, m.get("dir_late")!.of, m.get("dir_late")!.better], [1, 3, "down"]);
  assert.deepEqual([m.get("dir_not_met")!.value, m.get("dir_not_met")!.of], [1, 3]);
  assert.deepEqual([m.get("dir_on_time")!.value, m.get("dir_on_time")!.of, m.get("dir_on_time")!.better], [4, 6, "up"]);
});

test("IA products appear once a system lists any (SA-4(7))", () => {
  assert.ok(!metrics(xs).some((g) => /IA products/.test(g.title)));
  const m = flat(metrics([s({ ia: { total: 4, ok: 3, evaluated: 2, required: true } }), s({ ia: { total: 2, ok: 1, evaluated: 1, required: false } }), s({ ia: { total: 0, ok: 0, evaluated: 0, required: true } }), s({})]));
  assert.deepEqual([m.get("ia_systems")!.value, m.get("ia_systems")!.of], [2, 4]);
  assert.deepEqual([m.get("ia_ok")!.value, m.get("ia_ok")!.of], [4, 6]);
  assert.deepEqual([m.get("ia_evaluated")!.value, m.get("ia_evaluated")!.of], [3, 6]);
  assert.deepEqual([m.get("ia_required_gaps")!.value, m.get("ia_required_gaps")!.of, m.get("ia_required_gaps")!.better], [1, 4, "down"]);
});

test("agency- and contractor-operated systems are counted", async () => {
  const { metrics: mx } = await import("../src/lib/metrics-core.ts");
  const g = mx([s({ operatedBy: "Agency" }), s({ operatedBy: "Contractor" }), s({ operatedBy: "Contractor" }), s({})]).find((x) => x.title === "Inventory")!;
  const v = (k: string) => g.metrics.find((x) => x.key === k)!;
  assert.deepEqual([v("agency_operated").value, v("contractor_operated").value, v("contractor_operated").of], [1, 2, 4]);
});

test("DoD systems: CSSP alignment and DISN connection approvals", async () => {
  const { metrics: mx } = await import("../src/lib/metrics-core.ts");
  assert.ok(!mx([s({})]).some((g) => g.title === "DoD"), "no DoD systems: no group");
  const g = mx([
    s({ dod: { csspCurrent: true, disn: true, disnCurrent: true } }),
    s({ dod: { csspCurrent: false, disn: true, disnCurrent: false } }),
    s({ dod: { csspCurrent: true, disn: false, disnCurrent: false } }),
    s({}),
  ]).find((x) => x.title === "DoD")!;
  const v = (k: string) => { const m = g.metrics.find((x) => x.key === k)!; return `${m.value}/${m.of}`; };
  assert.deepEqual([v("dod_systems"), v("cssp_current"), v("disn_current")], ["3/4", "2/3", "1/2"]);
});

test("maintenance: records needing attention and remote sessions without MFA", async () => {
  const { metrics: mx } = await import("../src/lib/metrics-core.ts");
  assert.ok(!mx([s({}), s({ maint: { records: 0, attention: 0, noMfa90: 0 } })]).some((g) => g.title === "Maintenance"), "no log kept: no group");
  const g = mx([s({ maint: { records: 5, attention: 2, noMfa90: 1 } }), s({ maint: { records: 3, attention: 0, noMfa90: 0 } }), s({})]).find((x) => x.title === "Maintenance")!;
  const v = (k: string) => { const m = g.metrics.find((x) => x.key === k)!; return m.of == null ? String(m.value) : `${m.value}/${m.of}`; };
  assert.deepEqual([v("maint_systems"), v("maint_attention"), v("maint_no_mfa")], ["2/3", "2/8", "1"]);
});

test("certificate and classified-system groups appear only with data, counts only", () => {
  const titles = (xs: Parameters<typeof metrics>[0]) => metrics(xs).map((g) => g.title);
  assert.ok(!titles([s({})]).includes("PKI certificates (SC-17)"));
  assert.ok(!titles([s({})]).includes("Classified systems: facilities and personnel"));
  const gs = metrics([s({ certs: { inUse: 3, expired: 1, expiring: 1 }, classified: { facilities: 2, facilityProblems: 0, holders: 4, notCleared: 1 } }), s({ classified: { facilities: 0, facilityProblems: 1, holders: 2, notCleared: 2 } })]);
  const g = (t: string) => Object.fromEntries(gs.find((x) => x.title === t)!.metrics.map((m) => [m.key, [m.value, m.of]]));
  assert.deepEqual(g("PKI certificates (SC-17)"), { cert_systems: [1, 2], cert_in_use: [3, undefined], cert_expired: [1, 3], cert_expiring: [1, 3] });
  assert.deepEqual(g("Classified systems: facilities and personnel"), { cls_systems: [2, 2], cls_facility_ok: [1, 2], cls_cleared: [3, 6] });
});

test("account evidence from A.U.D.I.T.: only systems with a snapshot, active users, privileged users and stale snapshots", async () => {
  const { forModules } = await import("../src/lib/metrics-core.ts");
  assert.ok(!metrics(xs).some((g) => g.title.startsWith("Account evidence")), "no group until a system has a snapshot");
  const a = (o: Partial<NonNullable<SysFacts["acct"]>>) => ({ active: 10, compliant: 8, privActive: 2, privCompliant: 1, overdue: 3, missing: 1, oldestDays: 5, ...o });
  const gs = metrics([s({ acct: a({}) }), s({ acct: a({ active: 5, compliant: 5, privActive: 0, privCompliant: 0, overdue: 0, missing: 0, oldestDays: 45 }) }), s({})]);
  const m = flat(gs);
  assert.deepEqual([m.get("acct_systems")!.value, m.get("acct_systems")!.of], [2, 3]);
  assert.deepEqual([m.get("acct_fresh")!.value, m.get("acct_fresh")!.of], [1, 2], "a snapshot over 30 days old isn't fresh");
  assert.deepEqual([m.get("acct_compliant")!.value, m.get("acct_compliant")!.of], [13, 15]);
  assert.deepEqual([m.get("acct_priv_compliant")!.value, m.get("acct_priv_compliant")!.of], [1, 2]);
  assert.equal(m.get("acct_overdue")!.value, 3);
  assert.equal(m.get("acct_missing")!.value, 1);
  const without = new Set(["scans", "privacy", "contingency", "facilities", "personnel", "incidents", "integrations", "inventory"]);
  assert.ok(!forModules(gs, without).some((g) => g.title.startsWith("Account evidence")), "hidden when the A.U.D.I.T. module is off");
  assert.ok(forModules(gs, new Set([...without, "audit"])).some((g) => g.title.startsWith("Account evidence")));
});

test("security controls appear once a system has selected controls, after assessment", () => {
  assert.ok(!metrics(xs).some((g) => g.title === "Security controls"));
  const gs = metrics([
    s({ ctl: { total: 100, implemented: 90, satisfied: 70, ots: 5, notAssessed: 25, overdue: 10, otsUntracked: 2, regressed: 1, evidenceGaps: 4 } }),
    s({ ctl: { total: 50, implemented: 50, satisfied: 50, ots: 0, notAssessed: 0, overdue: 0 } }),
    s({ ctl: { total: 0, implemented: 0, satisfied: 0, ots: 0, notAssessed: 0, overdue: 0 } }),
    s({}),
  ]);
  const titles = gs.map((g) => g.title);
  assert.equal(titles.indexOf("Security controls"), titles.indexOf("Assessment and continuous monitoring") + 1);
  const m = flat(gs);
  assert.deepEqual([m.get("ctl_systems")!.value, m.get("ctl_systems")!.of], [2, 4]);
  assert.equal(m.get("ctl_total")!.value, 150);
  assert.deepEqual([m.get("ctl_implemented")!.value, m.get("ctl_implemented")!.of], [140, 150]);
  assert.deepEqual([m.get("ctl_satisfied")!.value, m.get("ctl_satisfied")!.of], [120, 150]);
  assert.equal(m.get("ctl_ots")!.value, 5);
  assert.equal(m.get("ctl_not_assessed")!.value, 25);
  assert.equal(m.get("ctl_overdue")!.value, 10);
  assert.deepEqual([m.get("ctl_satisfied_no_evidence")!.value, m.get("ctl_satisfied_no_evidence")!.of], [4, 120]);
  assert.deepEqual([m.get("ctl_ots_untracked")!.value, m.get("ctl_ots_untracked")!.of, m.get("ctl_regressed")!.value], [2, 5, 1]);
  assert.deepEqual([m.get("ctl_systems_implemented")!.value, m.get("ctl_systems_implemented")!.of], [1, 2]);
  assert.equal(m.get("ctl_ots")!.better, "down");
  assert.equal(m.get("ctl_satisfied")!.better, "up");
});

test("requirements met in the latest framework assessments, only where an assessment exists", () => {
  const fw = (o: Partial<NonNullable<SysFacts["fw"]>>) => ({ required: 1, met: 1, conditional: 0, cmmc: true, affirmDue: 0, planNeeded: true, planCurrent: true, scopeGaps: 0, ...o });
  assert.ok(!flat(metrics([s({ fw: fw({}) })])).has("fw_req_met"), "no assessment, no figure");
  const m = flat(metrics([s({ fw: fw({ reqMet: 100, reqTotal: 110 }) }), s({ fw: fw({ reqMet: 0, reqTotal: 0 }) }), s({ fw: fw({ reqMet: 15, reqTotal: 15 }) })]));
  assert.deepEqual([m.get("fw_req_met")!.value, m.get("fw_req_met")!.of], [115, 125]);
});

test("SP 800-171 scores: the lowest, those at 110, and those below the Conditional minimum of 88", () => {
  const fw = (o: Partial<NonNullable<SysFacts["fw"]>>) => ({ required: 1, met: 1, conditional: 0, cmmc: true, affirmDue: 0, planNeeded: true, planCurrent: true, scopeGaps: 0, ...o });
  assert.ok(!flat(metrics([s({ fw: fw({ scores110: [] }) })])).has("fw_score_low"), "no scored assessment, no figures");
  const m = flat(metrics([s({ fw: fw({ scores110: [110, 87] }) }), s({ fw: fw({ scores110: [88] }) }), s({ fw: fw({ scores110: [-23] }) })]));
  assert.equal(m.get("fw_score_low")!.value, -23, "scores can be negative");
  assert.equal(m.get("fw_score_low")!.better, "up");
  assert.deepEqual([m.get("fw_score_full")!.value, m.get("fw_score_full")!.of], [1, 4]);
  assert.deepEqual([m.get("fw_score_below_88")!.value, m.get("fw_score_below_88")!.of], [2, 4]);
});

test("incident figures: incidents rather than events, PII, reports on time, long-open and quickly closed", async () => {
  const { incidentFacts, DEFAULT_REPORT_HOURS } = await import("../src/lib/incident-core.ts");
  const now = Date.parse("2026-12-01T12:00:00Z");
  const i = (o: object) => ({ category: 1, pii: 0, stage: "Closed", detected_at: "2026-11-01T00:00:00Z", reported_at: null, closed_at: null, ...o });
  const f = incidentFacts([
    i({ reported_at: "2026-11-01T00:30:00Z", closed_at: "2026-11-10 00:00:00" }), // CAT 1, reported on time, closed in 9 days
    i({ category: 3, reported_at: "2026-11-03T00:00:00Z", closed_at: "2026-12-01 00:00:00" }), // event, reported late (24 h), closed in 30 days
    i({ category: 7, pii: 1, stage: "Analyzing", detected_at: "2026-10-01T00:00:00Z" }), // open 61 days, report overdue
    i({ category: 9, stage: "Detected", detected_at: "2026-11-30T00:00:00Z" }), // event, no report needed, open 1.5 days
    i({ category: 2, detected_at: "2025-01-01T00:00:00Z", closed_at: "2025-02-01 00:00:00" }), // too old to count
  ], DEFAULT_REPORT_HOURS, now);
  assert.deepEqual(f, { recent: 4, incidents: 2, pii: 1, reportsSettled: 3, reportsOnTime: 1, openIncidents: 1, longOpen: 1, closed: 2, closedQuickly: 2 });
  const g = metrics([{ ...base, inc: f }, base]).find((x) => x.title === "Incidents")!;
  const by = Object.fromEntries(g.metrics.map((m) => [m.key, m]));
  assert.deepEqual([by.incident_reports_on_time.value, by.incident_reports_on_time.of], [1, 3]);
  assert.equal(by.incidents_open_long.value, 1);
  assert.equal(metrics([base]).find((x) => x.title === "Incidents")!.metrics.length, 3, "only the counts without incident facts");
});

test("POA&M figures: high-severity open and late, over a year old, risk accepted, finished on time", async () => {
  const { poamFacts } = await import("../src/lib/poam-org-core.ts");
  const p = (o: object) => ({ severity: "High", status: "Open", scheduled_completion: "2027-01-01", created_at: "2026-10-01 00:00:00", completed_at: null, ...o });
  const f = poamFacts([
    p({ ms_overdue: 2 }), p({ severity: "Very High", scheduled_completion: "2026-11-01" }), p({ severity: "Low", created_at: "2025-06-01 00:00:00", scheduled_completion: null }),
    p({ status: "Risk Accepted" }),
    p({ status: "Completed", scheduled_completion: "2026-11-01", completed_at: "2026-10-30 12:00:00" }), p({ status: "Closed", scheduled_completion: "2026-11-01", completed_at: "2026-11-05" }),
    p({ status: "Completed", scheduled_completion: null, completed_at: "2026-11-05" }), p({ status: "Completed", scheduled_completion: "2025-01-01", completed_at: "2025-01-01" }),
  ], "2026-12-01");
  assert.deepEqual(f, { highOpen: 2, highLate: 1, overYear: 1, accepted: 1, acceptLapsed: 1, msOverdue: 1, finished: 2, finishedOnTime: 1 });
  assert.equal(poamFacts([p({ status: "Risk Accepted", acceptance_expires: "2027-06-01" }), p({ status: "Risk Accepted", acceptance_expires: "2026-11-30" })], "2026-12-01").acceptLapsed, 1, "expired counts, current doesn't");
  const g = metrics([{ ...base, poam: f }, base]).find((x) => x.title === "Vulnerabilities and POA&M")!;
  const by = Object.fromEntries(g.metrics.map((m) => [m.key, m]));
  assert.deepEqual([by.poam_high_late.value, by.poam_high_late.of, by.poam_on_time.value, by.poam_on_time.of], [1, 2, 1, 2]);
  assert.deepEqual([by.poam_acceptance_lapsed.value, by.poam_acceptance_lapsed.of], [1, 1]);
  assert.equal(by.poam_beyond_timeline.value, 0, "no timelines given: nothing counted");
  const { DEFAULT_TIMELINES } = await import("../src/lib/remediation-core.ts");
  const withT = poamFacts([p({ created_at: "2026-10-01 00:00:00", scheduled_completion: "2026-12-01" }), p({ created_at: "2026-11-15 00:00:00", scheduled_completion: "2026-12-01" })], "2026-12-01", DEFAULT_TIMELINES);
  assert.equal(withT.beyond, 1, "High from 2026-10-01 is due 2026-10-31");
  const g2 = metrics([{ ...base, poamOpen: 2, poam: withT }]).find((x) => x.title === "Vulnerabilities and POA&M")!;
  const m = g2.metrics.find((x) => x.key === "poam_beyond_timeline")!;
  assert.deepEqual([m.value, m.of, m.better], [1, 2, "down"]);
});

test("authorization figures: expiring within 180 days, with conditions, IATT, and the AO's conditions open and overdue", () => {
  const g = (xs: SysFacts[]) => Object.fromEntries(metrics(xs).find((x) => x.title === "Authorization")!.metrics.map((m) => [m.key, m]));
  assert.equal(g([base]).expiring180, undefined, "only with authorization facts");
  const by = g([
    { ...base, atoDays: 120, auth: { status: "ATO with Conditions", condOpen: 3, condOverdue: 1 } },
    { ...base, atoDays: 400, auth: { status: "IATT", condOpen: 0, condOverdue: 0 } },
    { ...base, authorized: false, atoDays: -5, auth: { status: "IATT", condOpen: 1, condOverdue: 1 } },
  ]);
  assert.deepEqual([by.expiring180.value, by.auth_conditions.value, by.auth_iatt.value, by.ato_conditions_open.value, by.ato_conditions_overdue.value, by.ato_conditions_overdue.of], [1, 1, 1, 4, 2, 4]);
});

test("continuous monitoring figures: last month's report submitted and acknowledged, evidence requests overdue", () => {
  const g = (xs: SysFacts[]) => Object.fromEntries(metrics(xs).find((x) => x.title === "Assessment and continuous monitoring")!.metrics.map((m) => [m.key, m]));
  assert.equal(g([base]).conmon_reported, undefined);
  const by = g([{ ...base, cm: { reportedLast: true, acknowledgedLast: false, evidenceOverdue: 2 } }, { ...base, cm: { reportedLast: false, acknowledgedLast: false, evidenceOverdue: 1 } }]);
  assert.deepEqual([by.conmon_reported.value, by.conmon_reported.of, by.conmon_acknowledged.value, by.conmon_acknowledged.of, by.evidence_overdue.value], [1, 2, 0, 1, 3]);
});

test("contingency, privacy review and interconnection figures", () => {
  const g = (xs: SysFacts[]) => Object.fromEntries(metrics(xs).find((x) => x.title === "Privacy, contingency and interconnections")!.metrics.map((m) => [m.key, m]));
  assert.equal(g([base]).cp_plan_current, undefined);
  const by = g([
    { ...base, cpx: { planCurrent: true, backupTested: false, lastResult: "Met", icExpiring: 1, privacyOverdue: false } },
    { ...base, cpx: { planCurrent: false, backupTested: true, lastResult: "Partially met", icExpiring: 2, privacyOverdue: true } },
    { ...base, cpx: { planCurrent: false, backupTested: false, lastResult: "", icExpiring: 0, privacyOverdue: false } },
  ]);
  assert.deepEqual([by.cp_plan_current.value, by.cp_backup_tested.value, by.cp_last_met.value, by.cp_last_met.of, by.ic_expiring.value, by.privacy_review_overdue.value], [1, 1, 1, 2, 3, 1]);
});

test("control baselines group: systems with one, missing controls, families in use, agency frequencies", () => {
  assert.ok(!metrics([s({})]).some((g) => g.title === "Control baselines"), "no baseline facts, no group");
  const m = flat(metrics([
    s({ bl: { family: "nist", missing: 0, agency: false, agencyShort: 0 } }),
    s({ bl: { family: "cms", missing: 2, agency: true, agencyShort: 14 } }),
    s({ bl: { family: "dhs", missing: 0, agency: true, agencyShort: 0 } }),
    s({ bl: { family: "none", missing: 0, agency: false, agencyShort: 0 } }),
  ]));
  assert.deepEqual([m.get("bl_systems")!.value, m.get("bl_systems")!.of], [3, 4]);
  assert.deepEqual([m.get("bl_missing_systems")!.value, m.get("bl_missing_systems")!.of, m.get("bl_missing")!.value], [1, 3, 2]);
  assert.deepEqual([m.get("bl_family_nist")!.value, m.get("bl_family_cms")!.value, m.get("bl_family_dhs")!.value], [1, 1, 1]);
  assert.equal(m.get("bl_family_fedramp"), undefined, "only families in use");
  assert.deepEqual([m.get("bl_agency_short_systems")!.value, m.get("bl_agency_short_systems")!.of, m.get("bl_agency_short")!.value], [1, 2, 14]);
  const plain = flat(metrics([s({ bl: { family: "nist", missing: 0, agency: false, agencyShort: 0 } })]));
  assert.equal(plain.get("bl_agency_short"), undefined, "no agency baselines, no agency metrics");
});
