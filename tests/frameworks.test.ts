import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Bundle } from "../src/lib/frameworks-build-core.ts";
import { cmmcIds, parsePoamExclusions, parseL3, parseL1Map, parseFar, ecfrSections, oscalControlId, titleCase } from "../src/lib/frameworks-build-core.ts";
import {
  requirements, score, outcome, fromObjectives, lifecycle, poamFields, fwReminders, addDays, addYears, conditionalMin, target, statementText, standing, holdsFrom, withRetained, retainUntil, RETAIN_YEARS, orgRow, orgSummary, orgCsvRow, ORG_CSV_HEAD, type Entry, type Result, type Done,
} from "../src/lib/frameworks-core.ts";

const B: Bundle = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "frameworks", "frameworks.json"), "utf8"));
const L2 = requirements(B, "l2"), L1 = requirements(B, "l1"), L3 = requirements(B, "l3"), R3 = requirements(B, "r3");
const t2 = target("cmmc-l2-self")!, t1 = target("cmmc-l1")!, t3 = target("cmmc-l3")!;
const all = (reqs: { id: string }[], v: Result, over: Record<string, Entry> = {}) => new Map(reqs.map((r) => [r.id, over[r.id] ?? { result: v }]));
const notMet = (ids: string[], extra: Partial<Entry> = {}) => Object.fromEntries(ids.map((id) => [id, { result: "NOT MET" as Result, ...extra }]));

test("the bundle matches what the sources state", () => {
  assert.equal(B.r2.reqs.length, 110);
  assert.equal(B.r2.reqs.reduce((k, r) => k + r.objectives.length, 0), 320, "SP 800-171A has 320 determination statements");
  assert.equal(L2.reduce((k, r) => k + (r.points ?? 0), 0), 313, "a Level 2 score runs from 110 down to -203");
  assert.equal(L2.filter((r) => r.poam).length, 46, "1-point requirements less the five 1-point exclusions");
  assert.deepEqual(L2.filter((r) => r.excluded).map((r) => r.id), ["AC.L2-3.1.20", "AC.L2-3.1.22", "PE.L2-3.10.3", "PE.L2-3.10.4", "PE.L2-3.10.5", "CA.L2-3.12.4"]);
  assert.equal(L1.length, 15);
  assert.deepEqual(L1.find((r) => r.id === "PE.L1-b.1.ix")!.nist, ["3.10.3", "3.10.4", "3.10.5"], "FAR (b)(1)(ix) was split by phrase into three R2 requirements");
  assert.ok(L1.every((r) => r.objectives.every((o) => !/\bCUI\b/.test(o.text))), "Level 1 objectives read FCI for CUI");
  assert.equal(L3.length, 24);
  assert.deepEqual(L3.filter((r) => !r.poam).map((r) => r.id).sort(), ["IR.L3-3.6.1e", "IR.L3-3.6.2e", "RA.L3-3.11.1e", "RA.L3-3.11.4e", "RA.L3-3.11.6e", "RA.L3-3.11.7e", "SI.L3-3.14.3e"]);
  assert.deepEqual(L3.find((r) => r.id === "AT.L3-3.2.1e")!.odps, ["upon initial hire, following a significant cyber event, and at least annually", "at least annually"]);
  assert.equal(R3.length, 97);
  assert.equal(requirements(B, "r3", { withdrawn: true }).length, 130);
  assert.ok(R3.find((r) => r.id === "03.01.01")!.controls.includes("ac-2"));
  assert.match(statementText(R3.find((r) => r.id === "03.01.08")!.statement!), /^a\. Enforce a limit of \[Assignment: organization-defined number\]/);
  assert.ok(B.sources.every((s) => /^[0-9a-f]{64}$/.test(s.sha256) && s.url.startsWith("https://")), "each source is recorded with its URL and SHA-256");
});

test("Level 2: all MET is a Final status with the maximum score", () => {
  const res = all(L2, "MET");
  const s = score(t2, L2, res);
  assert.equal(s.score, 110);
  assert.equal(outcome(t2, L2, res).label, "Final Level 2 (Self)");
  assert.equal(outcome(t2, L2, all(L2, "N/A")).label, "Final Level 2 (Self)", "N/A counts as MET");
});

test("Level 2: Conditional needs a score of at least 88 and only POA&M-eligible gaps", () => {
  assert.equal(conditionalMin(110), 88);
  assert.equal(conditionalMin(24), 20);
  const ones = L2.filter((r) => r.poam).map((r) => r.id);
  let res = all(L2, "MET", notMet(ones.slice(0, 22)));
  let o = outcome(t2, L2, res);
  assert.equal(score(t2, L2, res).score, 88);
  assert.equal(o.label, "Conditional Level 2 (Self)");
  res = all(L2, "MET", notMet(ones.slice(0, 23)));
  o = outcome(t2, L2, res);
  assert.equal(o.label, "No CMMC status");
  assert.match(o.why[0], /Score 87 of 110; Conditional status needs at least 88/);
  // A 5-point requirement NOT MET: score 105, but it may not be on a POA&M.
  o = outcome(t2, L2, all(L2, "MET", notMet(["AC.L2-3.1.1"])));
  assert.equal(o.label, "No CMMC status");
  assert.deepEqual(o.ineligible, [{ id: "AC.L2-3.1.1", why: "Worth 5 points; only requirements worth 1 point may be on a POA&M (32 CFR 170.21(a)(2)(ii))." }]);
  // A 1-point requirement the rule names as never permitted.
  o = outcome(t2, L2, all(L2, "MET", notMet(["AC.L2-3.1.20"])));
  assert.equal(o.label, "No CMMC status");
  assert.match(o.ineligible[0].why, /^External Connections \(CUI Data\): never permitted on a POA&M/);
});

test("Level 2: partially effective MFA and encryption, and the SSP", () => {
  // Encryption employed but not FIPS-validated: 3 points, and it may be on a POA&M.
  let res = all(L2, "MET", notMet(["SC.L2-3.13.11"], { partial: true }));
  assert.equal(score(t2, L2, res).score, 107);
  assert.equal(outcome(t2, L2, res).label, "Conditional Level 2 (Self)");
  res = all(L2, "MET", notMet(["SC.L2-3.13.11"]));
  assert.equal(score(t2, L2, res).score, 105, "no encryption: 5 points");
  assert.equal(outcome(t2, L2, res).label, "No CMMC status");
  // MFA only for remote and privileged users: 3 points, still more than 1, so no POA&M.
  res = all(L2, "MET", notMet(["IA.L2-3.5.3"], { partial: true }));
  assert.equal(score(t2, L2, res).score, 107);
  assert.equal(outcome(t2, L2, res).label, "No CMMC status");
  // No SSP: the assessment cannot be completed; it carries no points of its own.
  res = all(L2, "MET", notMet(["CA.L2-3.12.4"]));
  assert.equal(score(t2, L2, res).score, 110);
  const o = outcome(t2, L2, res);
  assert.equal(o.label, "Assessment could not be completed");
  assert.match(o.why[0], /170\.24\(c\)\(2\)\(i\)\(B\)\(5\)/);
  // Unassessed requirements keep it incomplete.
  res = all(L2, "MET"); res.set("AC.L2-3.1.3", { result: null });
  assert.equal(outcome(t2, L2, res).kind, "Incomplete");
});

test("Level 1 is all or nothing; Level 3 counts one point each", () => {
  assert.equal(outcome(t1, L1, all(L1, "MET")).label, "Final Level 1 (Self)");
  const o1 = outcome(t1, L1, all(L1, "MET", notMet(["SI.L1-b.1.xv"])));
  assert.equal(o1.label, "No CMMC status");
  assert.match(o1.why[0], /POA&Ms are not permitted/);
  const ok = L3.filter((r) => r.poam).map((r) => r.id);
  let res = all(L3, "MET", notMet(ok.slice(0, 4)));
  assert.equal(score(t3, L3, res).score, 20);
  assert.equal(outcome(t3, L3, res).label, "Conditional Level 3 (DIBCAC)");
  res = all(L3, "MET", notMet(ok.slice(0, 5)));
  assert.equal(outcome(t3, L3, res).label, "No CMMC status");
  res = all(L3, "MET", notMet(["IR.L3-3.6.1e"]));
  const o3 = outcome(t3, L3, res, undefined, { ok: false, note: "No Final Level 2 (C3PAO) recorded." });
  assert.equal(o3.label, "No CMMC status");
  assert.equal(o3.why[0], "No Final Level 2 (C3PAO) recorded.");
  assert.match(o3.ineligible[0].why, /^Security Operations Center: never permitted/);
});

test("a requirement's result follows from its objectives", () => {
  const ids = ["3.1.1[a]", "3.1.1[b]", "3.1.1[c]"];
  assert.equal(fromObjectives(ids, { "3.1.1[a]": "NOT MET" }), "NOT MET", "one NOT MET decides it even while others are open");
  assert.equal(fromObjectives(ids, { "3.1.1[a]": "MET", "3.1.1[b]": "N/A" }), null);
  assert.equal(fromObjectives(ids, { "3.1.1[a]": "MET", "3.1.1[b]": "N/A", "3.1.1[c]": "MET" }), "MET");
  assert.equal(fromObjectives(ids, { "3.1.1[a]": "N/A", "3.1.1[b]": "N/A", "3.1.1[c]": "N/A" }), "N/A");
  assert.equal(fromObjectives(ids, { "3.1.1[a]": "bogus", "3.1.1[b]": "MET", "3.1.1[c]": "MET" }), null);
});

test("dates: closeout within 180 days, validity, affirmations", () => {
  assert.equal(addDays("2026-06-01", 180), "2026-11-28");
  assert.equal(addYears("2024-02-29", 1), "2025-02-28");
  const cond = { status: "Completed", outcome: "Conditional", status_date: "2026-06-01", closeout_on: null };
  let l = lifecycle(t2, cond, [{ on: "2026-06-01", occasion: "Conditional status" }], "2026-11-28");
  assert.deepEqual([l.state, l.closeoutDue, l.affirmDue], ["Conditional", "2026-11-28", null]);
  l = lifecycle(t2, cond, [], "2026-11-29");
  assert.equal(l.state, "Conditional expired");
  assert.equal(l.affirmDue, "2026-06-01", "an affirmation is due when Conditional status is achieved");
  // After the closeout the status is Final, still dated from the Conditional status date.
  l = lifecycle(t2, { ...cond, outcome: "Final", closeout_on: "2026-09-15" }, [{ on: "2026-06-01", occasion: "Conditional status" }], "2026-11-28");
  assert.deepEqual([l.state, l.validUntil, l.affirmDue], ["Final", "2029-06-01", "2026-09-15"]);
  l = lifecycle(t2, { ...cond, outcome: "Final", closeout_on: "2026-09-15" }, [{ on: "2026-06-01", occasion: "Conditional status" }, { on: "2026-09-20", occasion: "POA&M closeout" }], "2026-11-28");
  assert.equal(l.affirmDue, "2027-09-20", "then annually");
  // Closed out the same day as the Conditional status: the Conditional affirmation does not count for the closeout.
  l = lifecycle(t2, { ...cond, outcome: "Final", closeout_on: "2026-06-01" }, [{ on: "2026-06-01", occasion: "Conditional status" }], "2026-11-28");
  assert.equal(l.affirmDue, "2026-06-01");
  l = lifecycle(t1, { status: "Completed", outcome: "Final", status_date: "2025-11-01", closeout_on: null }, [{ on: "2025-11-01", occasion: "Final status" }], "2026-11-28");
  assert.deepEqual([l.state, l.validUntil], ["Expired", "2026-11-01"], "Level 1 is reassessed annually");
  assert.equal(lifecycle(t2, { status: "Completed", outcome: "Final", status_date: null, closeout_on: null }, [], "2026-11-28").state, "Completed");
  assert.equal(lifecycle(t2, { status: "In progress", outcome: null, status_date: null, closeout_on: null }, [], "2026-11-28").state, "In progress");
});

test("POA&M items and reminders", () => {
  const r = L2.find((x) => x.id === "AC.L2-3.1.1")!;
  const p = poamFields(t2, r, { result: "NOT MET", note: "No account list." }, { name: "FY27 self-assessment", assessed_on: "2026-11-20", status_date: "2026-11-25" }, "2026-11-28");
  assert.equal(p.severity, "High");
  assert.equal(p.scheduled_completion, "2027-05-24");
  assert.match(p.description, /Not eligible for Conditional status: Worth 5 points/);
  assert.match(p.description, /Assessor notes: No account list\./);
  const enc = poamFields(t2, L2.find((x) => x.id === "SC.L2-3.13.11")!, { result: "NOT MET", partial: true }, { name: "x", assessed_on: null, status_date: null }, "2026-11-28");
  assert.equal(enc.severity, "Moderate");
  assert.doesNotMatch(enc.description, /Not eligible/);

  const rem = fwReminders({ system_id: 3, system: "Demo", assessments: [
    { id: 1, name: "a", target: "cmmc-l2-self", dates: { status: "Completed", outcome: "Conditional", status_date: "2026-06-15", closeout_on: null }, affirmed: [{ on: "2026-06-15", occasion: "Conditional status" }], notMetWithoutPoam: 2 },
    { id: 2, name: "b", target: "cmmc-l1", dates: { status: "Completed", outcome: "Final", status_date: "2025-12-10", closeout_on: null }, affirmed: [], notMetWithoutPoam: 0 },
    { id: 3, name: "c", target: "nist-171r2", dates: { status: "Completed", outcome: null, status_date: null, closeout_on: null }, affirmed: [], notMetWithoutPoam: 1 },
  ] }, "2026-11-28");
  assert.deepEqual(rem.map((x) => `${x.urgency} | ${x.title} | ${x.roles.join(",")}`), [
    "Due soon | CMMC Level 2 (Self): POA&M closeout due by 2026-12-12, or the Conditional status expires (32 CFR 170.21(b)). | ISSO,ISSM,SO",
    "Waiting | CMMC Level 2 (Self): 2 NOT MET requirements have no POA&M item (32 CFR 170.24(c)(2)(i)(B)(6)). | ISSO,ISSM,SO",
    "Due soon | CMMC Level 1 (Self): a new assessment is due by 2026-12-10. | ISSO,ISSM,SO",
    "Overdue | CMMC Level 1 (Self): affirmation of continuing compliance is due (entered in SPRS by the Affirming Official, 32 CFR 170.22). | SO,ISSM",
  ]);
  assert.ok(rem.every((x) => x.kind === "CMMC" && x.path.startsWith("/systems/3/frameworks/")));
  // Level 1 is required and met by a Final Level 2: the failed Level 1 self-assessment raises nothing.
  const l2final: Done = { id: 7, name: "l2", target: "cmmc-l2-self", dates: { status: "Completed", outcome: "Final", status_date: "2026-03-01", closeout_on: null },
    affirmed: [{ on: "2026-03-01", occasion: "Final status" }], assessed_on: "2026-03-01", met: 110, na: 0, notMet: 0, total: 110 };
  assert.deepEqual(fwReminders({ system_id: 3, system: "Demo", required: [{ target: "cmmc-l1", basis: "", standing: standing("cmmc-l1", [l2final], "2026-11-28") }], assessments: [
    { id: 4, name: "d", target: "cmmc-l1", dates: { status: "Completed", outcome: "None", status_date: null, closeout_on: null }, affirmed: [], notMetWithoutPoam: 1 },
  ] }, "2026-11-28"), []);
  const l1 = fwReminders({ system_id: 3, system: "Demo", assessments: [
    { id: 4, name: "d", target: "cmmc-l1", dates: { status: "Completed", outcome: "None", status_date: null, closeout_on: null }, affirmed: [], notMetWithoutPoam: 1 },
  ] }, "2026-11-28");
  assert.deepEqual(l1.map((x) => x.title), ["CMMC Level 1 (Self): no CMMC status. Remediate the NOT MET requirements and reassess; Level 1 permits no POA&M (32 CFR 170.15(a)(1), 170.21(a)(1))."]);
});

test("required frameworks: a higher CMMC status satisfies a lower one; Level 3 also needs a current Level 2 (C3PAO)", () => {
  const day = "2026-11-28";
  const done = (id: number, tgt: string, outcome: string | null, status_date: string | null, o: Partial<Done> = {}): Done => ({
    id, name: `a${id}`, target: tgt, dates: { status: "Completed", outcome, status_date, closeout_on: null }, affirmed: status_date ? [{ on: status_date, occasion: "Final status" }] : [],
    assessed_on: status_date, met: 110, na: 0, notMet: 0, total: 110, ...o,
  });
  const l2self = done(1, "cmmc-l2-self", "Final", "2026-03-01");
  let s = standing("cmmc-l1", [l2self], day);
  assert.equal(s.state, "Met");
  assert.match(s.detail, /^Final Level 2 \(Self\) until 2029-03-01\. It satisfies CMMC Level 1 \(Self\) for the same CMMC Assessment Scope \(32 CFR 170\.16\(a\)\)\.$/);
  assert.equal(standing("cmmc-l2-c3pao", [l2self], day).state, "Not assessed", "a self-assessment does not satisfy a C3PAO requirement");
  s = standing("nist-171r2", [l2self], day);
  assert.deepEqual([s.state, s.tone], ["Assessed", "ok"]);
  assert.match(s.detail, /a CMMC Level 2 \(Self\) assessment of the same requirements/);
  assert.equal(standing("nist-171r3", [l2self], day).state, "Not assessed", "Rev 3 is a different set of requirements");
  // Level 3 without a current Final Level 2 (C3PAO).
  const l3 = done(2, "cmmc-l3", "Final", "2026-06-01", { total: 24, met: 24 });
  s = standing("cmmc-l3", [l3], day);
  assert.deepEqual([s.state, s.tone], ["Not met", "bad"]);
  assert.match(s.detail, /A current Final Level 2 \(C3PAO\) is also required to keep Level 3/);
  assert.equal(standing("cmmc-l3", [l3, done(3, "cmmc-l2-c3pao", "Final", "2026-01-15")], day).state, "Met");
  assert.equal(standing("cmmc-l2-self", [l3], day).state, "Met", "Level 3 satisfies Level 2 (Self) (170.18(a))");
  // Conditional, lapsed, no status, no status date, affirmation due.
  s = standing("cmmc-l2-self", [done(4, "cmmc-l2-self", "Conditional", "2026-10-01")], day);
  assert.deepEqual([s.state, s.tone], ["Conditional", "warn"]);
  assert.equal(standing("cmmc-l2-self", [done(5, "cmmc-l2-self", "Conditional", "2026-01-02")], day).state, "Expired");
  assert.equal(standing("cmmc-l1", [done(6, "cmmc-l1", "Final", "2025-10-01")], day).state, "Expired", "Level 1 lasts a year");
  s = standing("cmmc-l1", [done(7, "cmmc-l1", "None", "2026-11-01")], day);
  assert.equal(s.state, "Not met");
  assert.match(s.detail, /earned no CMMC status/);
  assert.match(standing("cmmc-l1", [done(8, "cmmc-l1", "Final", null)], day).detail, /has no CMMC Status Date recorded/);
  s = standing("cmmc-l2-self", [{ ...done(9, "cmmc-l2-self", "Final", "2025-06-01"), affirmed: [{ on: "2025-06-01", occasion: "Final status" }] }], day);
  assert.deepEqual([s.state, s.tone], ["Met", "warn"]);
  assert.match(s.detail, /An affirmation is due \(2026-06-01\)/);
  // The newest of several assessments counts, and Final beats Conditional.
  s = standing("cmmc-l2-self", [done(10, "cmmc-l2-self", "Conditional", "2026-11-01"), done(11, "cmmc-l2-c3pao", "Final", "2026-02-01")], day);
  assert.equal(s.via?.id, 11);

  const rem = fwReminders({ system_id: 3, system: "Demo", assessments: [], required: [
    { target: "cmmc-l2-c3pao", basis: "Contract W91XXX-27-C-0042", standing: standing("cmmc-l2-c3pao", [], day) },
    { target: "nist-171r3", basis: "", standing: standing("nist-171r3", [], day) },
    { target: "cmmc-l3", basis: "", standing: standing("cmmc-l3", [l3], day) },
    { target: "cmmc-l1", basis: "", standing: standing("cmmc-l1", [l2self], day) },
  ] }, day);
  assert.deepEqual(rem.map((x) => `${x.urgency} | ${x.title}`), [
    "Overdue | CMMC Level 2 (C3PAO) is required (Contract W91XXX-27-C-0042), but no CMMC status is recorded.",
    "Waiting | NIST SP 800-171 Rev 3 is required, but no completed assessment is recorded.",
    `Overdue | CMMC Level 3 (DIBCAC) is required, but it is not met. ${standing("cmmc-l3", [l3], day).detail}`,
  ]);
});

test("assessment evidence is held: while an assessment is in progress, and six years after a CMMC status date", () => {
  const row = (artifact_id: number, target: string, status: string, status_date: string | null, assessed_on: string | null = status_date) => ({ artifact_id, name: `a${artifact_id}`, target, status, status_date, assessed_on });
  const h = holdsFrom([
    row(1, "cmmc-l2-self", "Completed", "2026-11-29"),
    row(2, "cmmc-l2-self", "In progress", null),
    row(3, "nist-171r2", "Completed", null, "2026-01-10"),
    row(4, "cmmc-l1", "Completed", "2019-05-01"),
    row(5, "cmmc-l1", "Completed", null, "2026-03-01"),
    row(6, "cmmc-l2-c3pao", "Completed", "2024-02-29"), row(6, "cmmc-l3", "Completed", "2026-06-01"),
    row(7, "cmmc-l2-self", "Completed", "2026-01-01"), row(7, "nist-171r3", "In progress", null),
  ], "2026-11-28");
  assert.deepEqual(h.get(1), { until: "2032-11-29", why: 'evidence for the CMMC Level 2 (Self) assessment "a1" (status date 2026-11-29)' });
  assert.deepEqual(h.get(2), { until: null, why: 'evidence in the assessment "a2", still in progress' });
  assert.equal(h.has(3), false, "the six-year rule is CMMC's; a plain 800-171 assessment holds nothing once completed");
  assert.equal(h.has(4), false, "a hold ends six years after the status date");
  assert.equal(h.get(5)?.until, "2032-03-01", "without a status date, the assessment date counts");
  assert.equal(h.get(6)?.until, "2032-06-01", "the longest hold wins");
  assert.equal(h.get(7)?.until, null, "evidence in an assessment in progress is held with no end date");
  assert.equal(RETAIN_YEARS, 6);
});

test("across systems: one row per required framework, with its dates, plan and scope", () => {
  const day = "2026-11-28";
  const via = (target: string, outcome: string, status_date: string, affirmed: string[] = [status_date]): Done => ({ id: 9, name: "x", target, dates: { status: "Completed", outcome, status_date, closeout_on: null },
    affirmed: affirmed.map((on) => ({ on, occasion: "Final status" })), assessed_on: status_date, met: 110, na: 0, notMet: 0, total: 110 });
  const sys = { id: 3, name: "Demo", acronym: "DMO" };
  const plan = { state: "Current" as const, published_on: "2026-05-01", due: "2027-05-01" };
  const met = orgRow(sys, { target: "cmmc-l2-c3pao", basis: "Contract", standing: standing("cmmc-l2-c3pao", [via("cmmc-l2-c3pao", "Final", "2024-01-20", ["2025-12-01"])], day) }, plan, { gaps: 2, espProblems: 1 }, day);
  assert.deepEqual([met.standing.state, met.valid_until, met.affirm_due, met.scope_gaps], ["Met", "2027-01-20", "2026-12-01", 2]);
  const cond = orgRow(sys, { target: "cmmc-l2-self", basis: "", standing: standing("cmmc-l2-self", [via("cmmc-l2-self", "Conditional", "2026-10-01")], day) }, plan, null, day);
  assert.deepEqual([cond.standing.state, cond.closeout_due, cond.valid_until], ["Conditional", "2027-03-30", null]);
  const r2 = orgRow(sys, { target: "nist-171r2", basis: "", standing: standing("nist-171r2", [], day) }, { state: "None", published_on: null, due: null }, { gaps: 2, espProblems: 1 }, day);
  assert.deepEqual([r2.standing.state, r2.scope_gaps, r2.affirm_due], ["Not assessed", null, null], "scope gaps are a CMMC matter");
  const s = orgSummary([met, cond, r2], day);
  assert.deepEqual([s.systems, s.total, s.met, s.conditional, s.gaps, s.affirmDue, s.expiring90, s.plans, s.scoping], [1, 3, 1, 1, 1, 0, 1, 1, 1]);
  const row = orgCsvRow(met);
  assert.equal(row.length, ORG_CSV_HEAD.length);
  assert.deepEqual([row[0], row[2], row[4], row[6], row[9], row[12]], ["Demo", "CMMC Level 2 (C3PAO)", "Met", "2027-01-20", "Current", "2"]);
});

test("source parsers", () => {
  assert.deepEqual(cmmcIds("AC.L2-3.1.1, IA-L2-3.5.1, AC.L2- 3.1.19, and AC.L3-3.1.2e", 2), ["AC.L2-3.1.1", "IA.L2-3.5.1", "AC.L2-3.1.19"]);
  assert.deepEqual(cmmcIds("(i) AC.L3-3.1.2e and SI.L3-3.14.6e", 3), ["AC.L3-3.1.2e", "SI.L3-3.14.6e"]);
  assert.deepEqual(parsePoamExclusions([
    "(iii) None of the following security requirements are included in the POA&M:", "(A) AC.L2-3.1.20 External Connections (CUI Data).", "(B) CA.L2-3.12.4 System Security Plan.",
    "(3) Level 3 certification assessment. ...", "(ii) The POA&M does not include any of following security requirements:", "(A) IR.L3-3.6.1e Security Operations Center.", "(b) POA&M closeout assessment.",
  ]), { l2: [{ id: "AC.L2-3.1.20", name: "External Connections (CUI Data)" }, { id: "CA.L2-3.12.4", name: "System Security Plan" }], l3: [{ id: "IR.L3-3.6.1e", name: "Security Operations Center" }] });
  const xml = `<P>Table 1 to &#xA7; 170.14(<E T="01">c</E>)(4)</P><TABLE><TBODY><TR>
<TD class="left">(iii) AT.L3-3.2.1e</TD>
<TD class="left">Provide training <E T="03">at least annually</E><E T="03">,</E> focused on threats &amp; more.</TD>
</TR></TBODY></TABLE>`;
  assert.deepEqual(parseL3(xml), [{ id: "AT.L3-3.2.1e", text: "Provide training at least annually, focused on threats & more.", odps: ["at least annually"] }]);
  const sec = ecfrSections(`<DIV8 N="170.15"><P>Table 2 to &#xA7; 170.15(c)(1)(ii)</P><TABLE><TR><TD>AC.L1-b.1.i</TD><TD>3.1.1</TD></TR><TR><TD>First phrase of PE.L1-b.1.ix (FAR b.1.ix *)</TD><TD>3.10.3</TD></TR><TR><TD>Second phrase of PE.L1-b.1.ix</TD><TD>3.10.4</TD></TR></TABLE><P>* Three of the 48 CFR 52.204-21 requirements</P></DIV8>`).get("170.15")!;
  assert.deepEqual([...parseL1Map(sec)], [["AC.L1-b.1.i", ["3.1.1"]], ["PE.L1-b.1.ix", ["3.10.3", "3.10.4"]]]);
  const far = parseFar(["Basic Safeguarding of Covered Contractor Information Systems (NOV 2021)", "(b) Safeguarding requirements and procedures. (1) The Contractor shall", "(i) Limit access.", "(xv) Scan.", "(2) Other requirements. x", "(iii) not this"]);
  assert.deepEqual(far, { items: [{ far: "b.1.i", text: "Limit access." }, { far: "b.1.xv", text: "Scan." }], clause: "Basic Safeguarding of Covered Contractor Information Systems (NOV 2021)" });
  assert.equal(oscalControlId("AC-02(03)"), "ac-2.3");
  assert.equal(oscalControlId("SR-11"), "sr-11");
  assert.equal(oscalControlId("SP 800-53"), null);
  assert.equal(titleCase("SYSTEM AND COMMUNICATIONS PROTECTION"), "System and Communications Protection");
});

test("holds recorded at completion outlast a reopen: the longer hold wins, an in-progress hold is kept, expired ones drop", () => {
  assert.equal(retainUntil("cmmc-l2-self", "2026-11-29", "2026-11-20"), "2032-11-29");
  assert.equal(retainUntil("cmmc-l1", null, "2026-03-01"), "2032-03-01");
  assert.equal(retainUntil("nist-171r2", "2026-11-29", "2026-11-20"), null, "no CMMC level, no retention");
  assert.equal(retainUntil("cmmc-l1", null, null), null);
  const base = new Map([[1, { until: null, why: "in progress" }], [2, { until: "2030-01-01", why: "older" }], [3, { until: "2035-01-01", why: "later" }]]);
  const h = withRetained(base, [
    { artifact_ids: [1, 2, 3, 4], until: "2032-11-29", name: "A", target: "cmmc-l2-self" },
    { artifact_ids: [5], until: "2020-01-01", name: "Old", target: "cmmc-l1" },
  ], "2026-12-01");
  assert.equal(h.get(1)!.until, null, "an in-progress hold stays");
  assert.equal(h.get(2)!.until, "2032-11-29", "the later end wins");
  assert.equal(h.get(3)!.until, "2035-01-01");
  assert.deepEqual(h.get(4), { until: "2032-11-29", why: 'evidence for the CMMC Level 2 (Self) assessment "A", kept from its completion' });
  assert.equal(h.has(5), false, "an ended retention holds nothing");
});
