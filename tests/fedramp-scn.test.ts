// FedRAMP Significant Change Notifications: business days, the notices each change type needs, and the JSON mapping.
import { test } from "node:test";
import assert from "node:assert/strict";
import { federalHolidays, addBizDays, scnSchedule, scnProblem, buildScn, parseScn, EMPTY_SCN, type Scn } from "../src/lib/fedramp-scn-core.ts";

test("federal holidays (5 U.S.C. 6103) on their observed days, as OPM lists them", () => {
  assert.deepEqual([...federalHolidays(2026)].sort(), ["2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25"]);
  const y27 = federalHolidays(2027);
  for (const d of ["2027-06-18", "2027-07-05", "2027-12-24", "2027-12-31"]) assert.ok(y27.has(d), `${d}: Saturday holidays move to Friday, Sunday ones to Monday, and 2028's New Year's Day to 2027-12-31`);
});

test("business days skip weekends and holidays, forward and back", () => {
  assert.equal(addBizDays("2026-12-21", 5), "2026-12-29", "Christmas skipped");
  assert.equal(addBizDays("2027-01-04", -1), "2026-12-31", "New Year's Day skipped going back");
  assert.equal(addBizDays("2026-11-30", 30), "2027-01-13");
});

const s = (o: Partial<Scn>): Scn => ({ ...EMPTY_SCN, sent: {}, ...o });
test("transformative: two notices before the start and three after; overdue, due, waiting and sent", () => {
  const t = s({ type: "Transformative", explanation: "x", plannedStart: "2027-02-01", sent: { initial: "2026-12-10" } });
  const sch = scnSchedule(t, { implemented_at: null, verified_at: null, emergency: false }, "2027-01-20");
  assert.deepEqual(sch.map((n) => [n.rule, n.due, n.state]), [
    ["SCN-TRF-NIP", addBizDays("2027-02-01", -30), "Sent"], ["SCN-TRF-NFP", addBizDays("2027-02-01", -10), "Overdue"],
    ["SCN-TRF-NAF", null, "Waiting"], ["SCN-TRF-NAV", null, "Waiting"], ["SCN-TRF-UPD", null, "Waiting"]]);
  const after = scnSchedule(t, { implemented_at: "2027-02-10 12:00:00", verified_at: "2027-02-20 09:00:00", emergency: false }, "2027-02-12");
  assert.equal(after.find((n) => n.key === "finished")!.due, addBizDays("2027-02-10", 5));
  assert.equal(after.find((n) => n.key === "verified")!.due, addBizDays("2027-02-20", 5));
  assert.equal(after.find((n) => n.key === "docs")!.due, addBizDays("2027-02-10", 30));
  // An emergency change may give the advance notices afterward (SCN-CSO-EMG).
  assert.equal(scnSchedule(s({ type: "Transformative", explanation: "x" }), { implemented_at: null, verified_at: null, emergency: true }, "2027-01-01")[0].state, "Retroactive");
});

test("adaptive: one notice within 10 business days after finishing; other types need none", () => {
  const a = scnSchedule(s({ type: "Adaptive", explanation: "x" }), { implemented_at: "2026-12-21", verified_at: null, emergency: false }, "2026-12-22");
  assert.deepEqual(a.map((n) => [n.rule, n.due, n.state]), [["SCN-ADP-NTF", "2027-01-06", "Due"]]);
  for (const type of ["", "Not significant", "Routine recurring", "Certification class change"] as const) assert.deepEqual(scnSchedule(s({ type, explanation: "x" }), { implemented_at: "2026-12-21", verified_at: null, emergency: false }, "2026-12-22"), []);
});

test("evaluation checks; the JSON only for adaptive and transformative changes, mapped field by field", () => {
  assert.match(scnProblem(s({ type: "Adaptive" }))!, /Explain why/);
  assert.match(scnProblem(s({ type: "Bogus" as never, explanation: "x" }))!, /Unknown/);
  assert.match(scnProblem(s({ plannedStart: "2027-02-01", plannedCompletion: "2027-01-01" }))!, /before the planned start/);
  assert.equal(scnProblem(s({})), null);
  assert.equal(buildScn(s({ type: "Routine recurring", explanation: "x" }), { title: "T", description: "", analysis: "", affected: [] }, "https://e/x"), null);
  const j = buildScn(s({ type: "Adaptive", explanation: "Small", reason: "R", customerImpact: "None", newRisks: "One", plan: "", plannedStart: "2027-01-05" }),
    { title: "Patch", description: "Library", analysis: "SIA", affected: ["SI-2"] }, "https://e/x")!;
  assert.deepEqual(j, { certificationPackageOverviewUri: "https://e/x", changeType: "Adaptive", changeTypeExplanation: "Small", changeDescription: "Patch: Library", reason: "R",
    customerImpact: "None\n\nNew risks or vulnerabilities: One", planAndTimeline: { summary: "No plan summary recorded.", plannedStart: "2027-01-05" }, impactedControls: ["SI-2"], impactAnalysis: "SIA" });
  assert.deepEqual(parseScn("not json"), { ...EMPTY_SCN, sent: {} });
});
