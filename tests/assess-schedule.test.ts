// When controls come due for assessment: next due day, state, due by a day, and the 12-month forecast.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, nextDue, dueState, dueBy, forecast } from "../src/lib/assess-schedule-core.ts";

const r = (control_id: string, last_assessed: string | null, assess_frequency_days = 365, included = 1) => ({ control_id, included, last_assessed, assess_frequency_days });

test("next due and state", () => {
  assert.equal(addDays("2026-12-05", 30), "2027-01-04");
  assert.equal(addDays("2024-02-28T10:00:00", 1), "2024-02-29", "a timestamp counts from its day");
  assert.equal(nextDue(r("a", "2026-01-01", 90)), "2026-04-01");
  assert.equal(nextDue(r("a", null)), null);
  assert.equal(dueState(r("a", null), "2026-12-05"), "Never assessed");
  assert.equal(dueState(r("a", "2025-12-01"), "2026-12-05"), "Overdue");
  assert.equal(dueState(r("a", "2025-12-20"), "2026-12-05"), "Due");
  assert.equal(dueState(r("a", "2026-06-01"), "2026-12-05"), "Current");
  assert.equal(dueState(r("a", "2025-12-05"), "2026-12-05"), "Due", "due today is not overdue");
});

test("due by a day: never assessed and due on or before it, selected controls only", () => {
  const rows = [r("never", null), r("on", "2026-01-31", 30), r("after", "2026-02-02", 30), r("out", null, 365, 0)];
  assert.deepEqual(dueBy(rows, "2026-03-02").map((x) => x.control_id), ["never", "on"]);
});

test("forecast: never assessed, overdue, by month from this month, and later", () => {
  const f = forecast([r("n", null), r("o", "2025-01-01"), r("dec", "2025-12-20"), r("jan", "2026-01-15", 365), r("m3", "2026-12-01", 60), r("far", "2026-12-01", 1095), r("out", null, 365, 0)], "2026-12-05");
  assert.equal(f.neverAssessed, 1); assert.equal(f.overdue, 1);
  assert.equal(f.months.length, 12);
  assert.equal(f.months[0].month, "2026-12"); assert.equal(f.months[11].month, "2027-11");
  assert.equal(f.months[0].due, 1, "December");
  assert.equal(f.months[1].due, 2, "January: one yearly, one 60-day");
  assert.equal(f.later, 1);
});

test("digest reminder: overdue and due soon for the SCA and ISSM; never assessed and tailored out left out", async () => {
  const { assessDueReminder } = await import("../src/lib/assess-schedule-core.ts");
  const s = { id: 7, name: "Sys" };
  const day = "2026-12-05";
  assert.equal(assessDueReminder(s, [r("ac-1", null), r("ac-2", "2026-06-01"), r("ac-3", "2025-01-01", 365, 0)], day), null);
  const soon = assessDueReminder(s, [{ ...r("ac-2", "2025-12-20"), label: "AC-2" }], day)!;
  assert.equal(soon.urgency, "Due soon"); assert.equal(soon.due, "2026-12-20"); assert.deepEqual(soon.roles, ["SCA", "ISSM"]);
  assert.match(soon.title, /^1 due within 30 days \(AC-2\)\./);
  const both = assessDueReminder(s, [{ ...r("ac-2", "2025-12-20"), label: "AC-2" }, { ...r("ac-3", "2025-10-01"), label: "AC-3" }], day)!;
  assert.equal(both.urgency, "Overdue"); assert.equal(both.due, "2026-10-01"); assert.equal(both.path, "/systems/7/assess");
  assert.match(both.title, /1 control\(s\) overdue for assessment \(AC-3\); 1 due within 30 days \(AC-2\)/);
  const many = assessDueReminder(s, Array.from({ length: 10 }, (_, i) => r(`ac-${i}`, "2025-01-01")), day)!;
  assert.match(many.title, /^10 control\(s\) overdue for assessment \(AC-0, .*AC-7, …\)/);
});

test("forecasts added together match one over all the rows; month edges and the day count by whole days", async () => {
  const { sumForecasts } = await import("../src/lib/assess-schedule-core.ts");
  const a = [r("n", null), r("o", "2025-01-01"), r("dec", "2025-12-20")], b = [r("jan", "2026-01-15"), r("far", "2026-12-01", 1095), r("x", null)];
  const day = "2026-12-05";
  assert.deepEqual(sumForecasts([forecast(a, day), forecast(b, day)], day), forecast([...a, ...b], day));
  assert.deepEqual(sumForecasts([], day), forecast([], day));
  // Last day of a month, first day of the next, a timestamp, and due today (not overdue).
  const f = forecast([r("eom", "2025-12-31"), r("bom", "2026-01-01"), r("ts", "2025-12-31T23:59:59"), r("today", "2025-12-05")], day);
  assert.equal(f.overdue, 0);
  assert.equal(f.months[0].due, 3, "December: due 2026-12-31 twice and today");
  assert.equal(f.months[1].due, 1, "January: due 2027-01-01");
  // A forecast on other months (a day in another month) adds to Later rather than the wrong month.
  assert.equal(sumForecasts([forecast([r("m", "2025-10-01", 400)], "2026-10-15")], day).later, 1);
});
