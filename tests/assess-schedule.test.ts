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
