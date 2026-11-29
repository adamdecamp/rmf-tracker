import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, doneOn, stateOf, generate, forecast, scheduleFlags, planProblem, addDays, type Milestone } from "../src/lib/schedule-core.ts";

const today = "2026-11-28";
const m = (o: Partial<Milestone> = {}): Milestone => ({ key: "x", title: "X", planned: null, baseline: null, actual: null, detected: null, ...o });

test("detecting actual dates from records", () => {
  const ev = [{ kind: "ssp" as const, date: "2025-02-01 10:00:00" }, { kind: "ssp" as const, date: "2026-03-05 09:00:00" }, { kind: "decision" as const, date: "2026-09-01" }];
  assert.equal(detect("ssp", ev, "2026-01-01"), "2026-03-05");
  assert.equal(detect("ssp", ev, null), "2025-02-01");
  assert.equal(detect("implemented", ev, null), null);
  assert.equal(detect("decision", ev, "2026-10-01"), null);
  assert.equal(doneOn(m({ actual: "2026-01-02", detected: "2026-01-05" })), "2026-01-02");
});

test("milestone state", () => {
  assert.deepEqual(stateOf(m({ planned: "2026-11-01", baseline: "2026-10-01" }), today), { state: "Late", slip: 31, late: 27 });
  assert.equal(stateOf(m({ planned: "2026-12-05" }), today).state, "Due soon");
  assert.equal(stateOf(m({ planned: "2027-02-01" }), today).state, "Planned");
  assert.equal(stateOf(m(), today).state, "Unplanned");
  assert.deepEqual(stateOf(m({ planned: "2026-11-01", detected: "2026-11-10" }), today), { state: "Done", slip: null, late: 9 });
});

test("generating a plan", () => {
  const g = generate("2027-09-30", [m({ key: "ssp", planned: "2027-01-15", baseline: "2027-01-10" })], false);
  assert.equal(g.length, 7);
  assert.equal(g.find((x) => x.key === "decision")!.planned, "2027-09-30");
  assert.equal(g.find((x) => x.key === "categorized")!.planned, addDays("2027-09-30", -270));
  assert.equal(g.find((x) => x.key === "ssp")!.planned, "2027-01-15"); // kept
  assert.equal(g.find((x) => x.key === "ssp")!.baseline, "2027-01-10");
  assert.equal(generate("2027-09-30", [m({ key: "ssp", planned: "2027-01-15" })], true).find((x) => x.key === "ssp")!.planned, addDays("2027-09-30", -210));
});

test("forecast and flags", () => {
  const ms = [m({ key: "sap", title: "SAP", planned: "2026-11-08" }), m({ key: "decision", title: "Decision", planned: "2027-03-01", baseline: "2027-01-15" })];
  assert.deepEqual(forecast(ms, today), { date: "2027-03-21", shift: 20, done: false });
  const t = scheduleFlags(ms, today, "2027-03-10").map((f) => `${f.level}: ${f.text}`).join("\n");
  assert.match(t, /amber: 1 milestone\(s\) late: SAP/);
  assert.match(t, /red: Forecast authorization decision 2027-03-21 is after the current authorization expires \(2027-03-10\)/);
  assert.match(t, /slipped 65 days/);
  assert.equal(forecast([m({ key: "decision", detected: "2026-09-01" })], today)!.done, true);
  assert.equal(forecast([m({ key: "decision" })], today), null);
  assert.deepEqual(scheduleFlags([m({ key: "decision", planned: "2027-01-01", baseline: "2027-01-01" })], today, null), []);
});

test("validation", () => {
  assert.match(planProblem([{ key: "a", title: " ", planned: null, actual: null }], today)!, /title/);
  assert.match(planProblem([{ key: "a", title: "SAP", planned: null, actual: "2027-01-01" }], today)!, /future/);
  assert.equal(planProblem([{ key: "a", title: "SAP", planned: "2027-01-01", actual: "2026-11-01" }], today), null);
});
