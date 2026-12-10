import { test } from "node:test";
import assert from "node:assert/strict";
import { capPicture, currentPhase, overdueMilestones, milestoneProblem, milestone, MILESTONES, PHASES } from "../src/lib/cap-core.ts";

const inProgress = { status: "In progress", outcome: null, status_date: null, closeout_on: null };

test("every milestone belongs to one of the four CAP phases", () => {
  assert.deepEqual(PHASES.map((p) => p.id), ["plan", "conduct", "report", "closeout"]);
  for (const p of PHASES) assert.ok(MILESTONES.some((m) => m.phase === p.id), p.id);
});

test("phases start, run and finish with their milestones; the closeout is needed only after a Conditional status", () => {
  const rows = [
    { key: "request", planned_on: null, done_on: "2026-10-01", owner: "ISSM", note: "" },
    { key: "plan", planned_on: "2026-11-01", done_on: null, owner: "C3PAO lead", note: "" },
    { key: "kickoff", planned_on: "2027-01-10", done_on: null, owner: "", note: "" },
  ];
  const ph = capPicture(rows, inProgress, "2026-12-10");
  assert.deepEqual(ph.map((p) => p.state), ["In progress", "Not started", "Not started", "Not needed"]);
  assert.equal(currentPhase(ph)?.id, "plan");
  assert.deepEqual(overdueMilestones(ph).map((m) => m.key), ["plan"], "planned before today and not done");
  assert.equal(ph[0].start, "2026-10-01");
  assert.equal(ph[1].milestones.find((m) => m.key === "kickoff")?.state, "Planned");
});

test("the results submission and the closeout take their dates from the assessment", () => {
  const a = { status: "Completed", outcome: "Conditional", status_date: "2026-11-02", closeout_on: null };
  const ph = capPicture([], a, "2026-12-10");
  const sub = ph[2].milestones.find((m) => m.key === "submitted")!, close = ph[3].milestones[0];
  assert.deepEqual([sub.done_on, sub.state], ["2026-11-02", "Done"]);
  assert.deepEqual([ph[3].state, close.planned_on, close.state], ["Not started", "2027-05-01", "Planned"], "180 days after the status date");
  assert.equal(capPicture([], { ...a, closeout_on: "2027-02-01" }, "2027-02-02")[3].state, "Done");
});

test("milestone dates are checked", () => {
  const today = "2026-12-10";
  assert.equal(milestoneProblem(milestone("kickoff"), { planned_on: "2027-01-01", done_on: null }, today), null);
  assert.match(milestoneProblem(milestone("kickoff"), { planned_on: null, done_on: "2027-01-01" }, today) ?? "", /future/);
  assert.match(milestoneProblem(milestone("kickoff"), { planned_on: "2026-02-30", done_on: null }, today) ?? "", /as a date/);
  assert.match(milestoneProblem(milestone("submitted"), { planned_on: null, done_on: "2026-12-01" }, today) ?? "", /recorded on the assessment/);
  assert.match(milestoneProblem(milestone("nope"), { planned_on: null, done_on: null }, today) ?? "", /Unknown/);
});
