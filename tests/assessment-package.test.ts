import { test } from "node:test";
import assert from "node:assert/strict";
import { packageStanding, ASSESS_TYPES, isFormal } from "../src/lib/profile-assess-core.ts";

test("the package never claims more than the assessment is", () => {
  const internal = ASSESS_TYPES.find((t) => !isFormal(t))!, formal = ASSESS_TYPES.find((t) => isFormal(t))!;
  const open = packageStanding({ status: "In progress", type: internal, formal_ref: "", completed_at: null, completer: null });
  assert.match(open[0], /NOT FINAL/); assert.match(open[1], /not an audit opinion, attestation, certification or authorization/);
  const done = packageStanding({ status: "Completed", type: formal, formal_ref: "", completed_at: "2026-11-30 01:00:00", completer: "Pat" });
  assert.match(done[0], /^Completed 2026-11-30 by Pat; the results are read-only/);
  assert.match(done[1], /no report or certificate reference recorded.*issuing body's document/);
  assert.match(packageStanding({ status: "Completed", type: formal, formal_ref: "RPT-1", completed_at: null, completer: null })[1], /reference RPT-1/);
  assert.match(done[2], /assessor's decision/);
});

import { coverageSplit, gapAnalysis } from "../src/lib/profile-assess-core.ts";

const T = (mapped: boolean, findings = 0, openFindings = 0, toolEvidence = 0) => ({ mapped, findings, openFindings, toolEvidence });

test("three coverages stay apart; tool data on an unmapped requirement is not technical coverage", () => {
  const tech = new Map([["A", T(true, 2, 1)], ["B", T(true, 0, 0, 1)], ["C", T(true)], ["D", T(false)]]);
  const c = coverageSplit(["A", "B", "C", "D"], [{ ref: "A", result: "Satisfied" }, { ref: "B", result: "Not assessed" }], tech);
  assert.deepEqual({ assessed: c.assessed, mapped: c.mapped, technical: c.technical, total: c.total }, { assessed: 1, mapped: 3, technical: 2, total: 4 });
  assert.match(c.explain, /Assessment coverage: 1 of 4.*Control coverage: 3.*Technical coverage: 2.*not a result and does not count toward readiness/);
});

test("gap analysis: shortfalls first, then evidence, then open findings, then unmapped and unassessed", () => {
  const tech = new Map([["NS", T(true)], ["PS", T(true)], ["SE", T(true)], ["SF", T(true, 1, 1)], ["NA", T(true, 1, 1)], ["UF", T(true, 2, 2)], ["UM", T(false)], ["OK", T(true, 1, 0)]]);
  const rows = [
    { ref: "NS", result: "Not satisfied", evidence: "Collected", remediation: "Open" },
    { ref: "PS", result: "Partially satisfied", evidence: "Not collected", remediation: "In progress" },
    { ref: "SE", result: "Satisfied", evidence: "Stale", remediation: "None" },
    { ref: "SF", result: "Satisfied", evidence: "Reviewed", remediation: "None" },
    { ref: "NA", result: "Not applicable", evidence: "Not collected", remediation: "None" },
    { ref: "OK", result: "Satisfied", evidence: "Reviewed", remediation: "None" },
  ];
  const g = gapAnalysis(["NS", "PS", "SE", "SF", "NA", "UF", "UM", "OK"], rows, tech);
  assert.deepEqual(g.map((x) => x.ref), ["NS", "PS", "SE", "SF", "UF", "UM"]);
  assert.deepEqual(g[1].reasons, ["Partially satisfied", "No evidence collected for this result"]);
  assert.match(g[3].reasons[0], /1 open tool finding\(s\) on mapped controls \(check the result still holds\)/);
  assert.equal(g[1].remediation, "In progress"); assert.equal(g[4].result, "Not assessed");
  assert.deepEqual(g[5].reasons, ["Not assessed and not mapped to any library control"]);
});

import { assignmentState, assignmentProblem } from "../src/lib/profile-assess-core.ts";

test("assigned requirements: done once a result is recorded; otherwise late, due soon within 14 days, or open", () => {
  const t = "2026-11-30";
  assert.equal(assignmentState({ result: "Satisfied", due_date: "2026-01-01" }, t), "Done");
  assert.equal(assignmentState({ result: "Not assessed", due_date: "2026-11-29" }, t), "Late");
  assert.equal(assignmentState({ result: "Not assessed", due_date: "2026-12-14" }, t), "Due soon");
  assert.equal(assignmentState({ result: "Not assessed", due_date: "2026-12-15" }, t), "Open");
  assert.equal(assignmentState({ result: "Not assessed", due_date: null }, t), "Open");
  assert.match(assignmentProblem({ refs: [], due: null, today: t, periodEnd: null })!, /at least one/);
  assert.match(assignmentProblem({ refs: ["A.1"], due: "2026-11-01", today: t, periodEnd: null })!, /past/);
  assert.equal(assignmentProblem({ refs: ["A.1"], due: "", today: t, periodEnd: null }), null);
});

import { profilePoamFields } from "../src/lib/profile-assess-core.ts";

test("POA&M fields for a shortfall: named by profile and requirement, severity a starting point, no invented date", () => {
  const p = profilePoamFields({ profile: "ISO 27001", edition: "2022", ref: "A.5.15", title: "Access control", result: "Partially satisfied", note: "No review of contractor access", due_date: null, assessment: "FY27 readiness" });
  assert.equal(p.weakness, "ISO 27001 2022 A.5.15: Access control");
  assert.match(p.description, /Partially satisfied in the assessment "FY27 readiness"\. What is missing: No review of contractor access/);
  assert.equal(p.severity, "Low"); assert.equal(p.scheduled_completion, null); assert.equal(p.source, "Framework profile assessment");
  assert.equal(profilePoamFields({ profile: "X", edition: "1", ref: "R", title: "", result: "Not satisfied", note: "", due_date: "2027-01-01", assessment: "A" }).severity, "Moderate");
});

import { approvalProblem } from "../src/lib/profile-assess-core.ts";

test("approval: only submitted assessments, only by someone who may assess, never by the submitter", () => {
  assert.match(approvalProblem({ status: "In progress", submittedBy: 1, approver: 2, mayAssess: true })!, /submitted for review/);
  assert.match(approvalProblem({ status: "In review", submittedBy: 1, approver: 2, mayAssess: false })!, /Only an administrator/);
  assert.match(approvalProblem({ status: "In review", submittedBy: 2, approver: 2, mayAssess: true })!, /Someone other/);
  assert.equal(approvalProblem({ status: "In review", submittedBy: 1, approver: 2, mayAssess: true }), null);
});

import { ruleOf } from "../src/lib/profile-assess-core.ts";
test("review rule: two-person unless single is chosen; anything unknown is the stricter rule", () => {
  assert.equal(ruleOf("single"), "single");
  for (const v of [null, undefined, "", "two-person", "SINGLE", "x"]) assert.equal(ruleOf(v as string), "two-person");
});

import { reviewWait, REVIEW_WAIT_DAYS } from "../src/lib/profile-assess-core.ts";
test("the standing names the review trail; waiting reviews become reminders after a week", () => {
  const base = { type: ASSESS_TYPES.find((t) => !isFormal(t))!, formal_ref: "", completed_at: "2026-11-30", completer: "Pat" };
  assert.match(packageStanding({ ...base, status: "Completed", review_rule: "two-person", submitter: "Sam" })[0], /two-person review rule, submitted by Sam and approved by someone else/);
  assert.match(packageStanding({ ...base, status: "Completed", review_rule: "single" })[0], /single-person review rule, with no second-person approval/);
  assert.match(packageStanding({ ...base, status: "In review", submitter: "Sam", submitted_at: "2026-11-01 10:00:00" })[0], /NOT FINAL\. Submitted by Sam on 2026-11-01 and awaiting/);
  assert.equal(reviewWait("2026-11-25 09:00:00", "2026-11-30"), null);
  assert.deepEqual(reviewWait("2026-11-23", "2026-11-30"), { days: REVIEW_WAIT_DAYS, urgency: "Due soon" });
  assert.equal(reviewWait("2026-11-01", "2026-11-30")!.urgency, "Overdue");
  assert.equal(reviewWait(null, "2026-11-30"), null); assert.equal(reviewWait("garbage", "2026-11-30"), null);
});
