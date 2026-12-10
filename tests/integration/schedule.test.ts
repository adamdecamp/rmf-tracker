// The RMF schedule in the database: planning from a target date, baselines, slip, custom milestones and re-baselining.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePlan, savePlan, rebaseline, addMilestone, deleteMilestone, milestones, cycleStart } from "../../src/lib/schedule.ts";
import { user, system, role } from "./fixtures.ts";

test("a plan from the target date; the first planned date is the baseline until someone re-baselines", () => {
  const sid = system("TEST schedule"), isso = user(), issm = user(), sca = user();
  role(isso, sid, "ISSO"); role(issm, sid, "ISSM"); role(sca, sid, "SCA");
  assert.throws(() => generatePlan(sca, sid, "2027-06-30", null, false), /plan the schedule/);
  assert.throws(() => generatePlan(isso, sid, "2027-06-30", "2027-07-01", false), /starts after the target/);
  generatePlan(isso, sid, "2027-06-30", "2026-09-01", false);
  assert.equal(cycleStart(sid), "2026-09-01");
  const ms = milestones(sid);
  const by = (k: string) => ms.find((m) => m.key === k)!;
  assert.equal(ms.length, 7);
  assert.equal(by("decision").planned, "2027-06-30");
  assert.equal(by("package").planned, "2027-05-31", "30 days before the decision");
  assert.equal(by("categorized").planned, "2026-10-03", "270 days before");
  assert.ok(ms.every((m) => m.baseline === m.planned));

  // Moving a date keeps the baseline, so the slip shows; an actual date can't be in the future.
  const dec = by("decision");
  const row = (m: typeof dec, o: Partial<{ planned: string | null; actual: string | null; title: string }> = {}) => ({ id: m.id, title: m.title, planned: m.planned, actual: m.actual, notes: "", ...o });
  assert.throws(() => savePlan(isso, sid, [row(dec, { actual: "2999-01-01" })], null), /actual date is in the future/);
  assert.equal(savePlan(isso, sid, [row(dec, { planned: "2027-08-15" })], "2026-09-01"), 1);
  const moved = milestones(sid).find((m) => m.key === "decision")!;
  assert.deepEqual([moved.planned, moved.baseline], ["2027-08-15", "2027-06-30"]);
  assert.equal(savePlan(isso, sid, [row(moved, { title: "renamed" })], "2026-09-01"), 0, "no date changed");
  assert.equal(milestones(sid).find((m) => m.key === "decision")!.title, "Authorization decision", "a standard milestone keeps its title");

  // A new plan without "replace" keeps dates already set.
  generatePlan(isso, sid, "2027-12-31", "2026-09-01", false);
  assert.equal(milestones(sid).find((m) => m.key === "decision")!.planned, "2027-08-15");
  generatePlan(isso, sid, "2027-12-31", "2026-09-01", true);
  assert.equal(milestones(sid).find((m) => m.key === "decision")!.planned, "2027-12-31");
  assert.equal(milestones(sid).find((m) => m.key === "decision")!.baseline, "2027-06-30", "replacing dates still keeps the baseline");

  assert.throws(() => rebaseline(isso, sid, "new target"), /re-baseline the schedule/);
  assert.throws(() => rebaseline(issm, sid, " "), /Say why/);
  assert.equal(rebaseline(issm, sid, "AO moved the decision"), 7);
  assert.ok(milestones(sid).every((m) => m.baseline === m.planned));
  assert.equal(rebaseline(issm, sid, "again"), 0);
});

test("custom milestones can be added, renamed and deleted; standard ones can't be deleted", () => {
  const sid = system("TEST schedule custom"), isso = user(), other = system("TEST schedule other");
  role(isso, sid, "ISSO"); role(isso, other, "ISSO");
  generatePlan(isso, sid, "2027-06-30", null, false);
  assert.throws(() => addMilestone(isso, sid, " ", null), /Give the milestone a title/);
  addMilestone(isso, sid, "Pen test", "2027-03-01");
  addMilestone(isso, sid, "Tabletop", null);
  const custom = milestones(sid).filter((m) => m.custom);
  assert.deepEqual(custom.map((m) => m.title).sort(), ["Pen test", "Tabletop"]);
  assert.notEqual(custom[0].key, custom[1].key);
  const pen = custom.find((m) => m.title === "Pen test")!;
  savePlan(isso, sid, [{ id: pen.id, title: "Penetration test", planned: pen.planned, actual: null, notes: "" }], null);
  assert.ok(milestones(sid).some((m) => m.title === "Penetration test"), "a custom milestone can be renamed");
  assert.throws(() => savePlan(isso, other, [{ id: pen.id, title: "x", planned: null, actual: null, notes: "" }], null), /Milestone not found/, "not through another system");
  assert.throws(() => deleteMilestone(isso, sid, milestones(sid).find((m) => m.key === "ssp")!.id), /can't be deleted/);
  deleteMilestone(isso, sid, pen.id);
  assert.equal(milestones(sid).filter((m) => m.custom).length, 1);
  assert.throws(() => deleteMilestone(isso, other, custom.find((m) => m.title === "Tabletop")!.id), /Milestone not found/);
});
