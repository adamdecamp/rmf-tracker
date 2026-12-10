import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { generatePlan, savePlan, rebaseline, addMilestone, deleteMilestone, milestones, schedulePicture, STANDARD } from "../../src/lib/schedule.ts";
import { user, system, role } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test("RMF schedule: plan from a target date, edits keep the first baseline, re-baseline resets it", () => {
  const isso = user(), ao = user(), outsider = user();
  const sys = system("TEST schedule system");
  role(isso, sys, "ISSO"); role(ao, sys, "AO");
  const target = day(300);
  assert.throws(() => generatePlan(outsider, sys, target, null, false), /plan the schedule/);
  assert.throws(() => generatePlan(isso, sys, target, day(400), false), /starts after the target/);
  generatePlan(isso, sys, target, day(1), false);
  let ms = milestones(sys);
  assert.deepEqual(ms.map((m) => m.key), STANDARD.map((s) => s.key));
  assert.equal(ms.find((m) => m.key === "decision")!.planned, target);
  assert.equal(ms.find((m) => m.key === "package")!.planned, day(270));
  assert.ok(ms.every((m) => m.baseline === m.planned));
  // Planning again without replace keeps the dates already set.
  generatePlan(isso, sys, day(330), day(1), false);
  assert.equal(milestones(sys).find((m) => m.key === "decision")!.planned, target);
  // A moved date keeps the original baseline, so the slip shows.
  const dec = ms.find((m) => m.key === "decision")!;
  const rows = ms.map((m) => ({ id: m.id, title: m.title, planned: m.id === dec.id ? day(320) : m.planned, actual: null, notes: "" }));
  assert.equal(savePlan(isso, sys, rows, day(1)), 1);
  ms = milestones(sys);
  assert.equal(ms.find((m) => m.key === "decision")!.planned, day(320));
  assert.equal(ms.find((m) => m.key === "decision")!.baseline, target);
  assert.throws(() => savePlan(isso, sys, rows.map((r) => ({ ...r, actual: r.id === dec.id ? day(5) : null })), day(1)), /in the future/);
  // Re-baselining is for the ISSM, SO or AO, with a reason.
  assert.throws(() => rebaseline(isso, sys, "TEST"), /re-baseline the schedule/);
  assert.throws(() => rebaseline(ao, sys, " "), /Say why/);
  assert.equal(rebaseline(ao, sys, "TEST scope change"), 1);
  assert.equal(milestones(sys).find((m) => m.key === "decision")!.baseline, day(320));
  assert.equal(schedulePicture(sys).cycleStart, day(1));
});

test("RMF schedule: custom milestones can be added and deleted, standard ones only cleared; ids from another system are refused", () => {
  const isso = user();
  const sys = system("TEST schedule custom system"), other = system("TEST schedule other system");
  role(isso, sys, "ISSO"); role(isso, other, "ISSO");
  generatePlan(isso, sys, day(200), null, false);
  assert.throws(() => addMilestone(isso, sys, " ", null), /title/);
  addMilestone(isso, sys, "TEST pen test", day(100));
  const custom = milestones(sys).find((m) => m.custom)!;
  assert.equal(custom.title, "TEST pen test");
  const std = milestones(sys).find((m) => !m.custom)!;
  assert.throws(() => deleteMilestone(isso, sys, std.id), /can't be deleted/);
  assert.throws(() => deleteMilestone(isso, other, custom.id), /not found/);
  assert.throws(() => savePlan(isso, other, [{ id: custom.id, title: "TEST", planned: null, actual: null, notes: "" }], null), /not found/);
  deleteMilestone(isso, sys, custom.id);
  assert.ok(!milestones(sys).some((m) => m.custom));
  // A decided authorization counts as the decision milestone's detected date.
  run("INSERT INTO schedules(system_id, cycle_start) VALUES (?, ?) ON CONFLICT(system_id) DO UPDATE SET cycle_start = excluded.cycle_start", sys, day(-30));
  run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date) VALUES (?, 'ATO', 'Low', ?)", sys, day(-1));
  assert.equal(milestones(sys).find((m) => m.key === "decision")!.detected, day(-1));
});
