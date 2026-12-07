// Control implementation plans: state of each control on a day, a system's summary, and the digest reminder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planState, planSummary, planReminder, type PlanRow } from "../src/lib/impl-plan-core.ts";
import { controlNeed } from "../src/lib/assign-core.ts";

const today = "2026-12-06";
const r = (label: string, o: Partial<PlanRow> = {}): PlanRow => ({ label, included: 1, control_type: "System-Specific", impl_status: "Planned", planned_date: null, ...o });

test("plan state: late, due within 30 days, scheduled or no date; only own controls not yet implemented", () => {
  assert.equal(planState(r("AC-1", { planned_date: "2026-12-05" }), today), "Late");
  assert.equal(planState(r("AC-1", { planned_date: today }), today), "Due soon");
  assert.equal(planState(r("AC-1", { planned_date: "2027-01-05" }), today), "Due soon", "30 days out");
  assert.equal(planState(r("AC-1", { planned_date: "2027-01-06" }), today), "Scheduled");
  assert.equal(planState(r("AC-1"), today), "No date");
  assert.equal(planState(r("AC-1", { impl_status: "Partially Implemented", planned_date: "2026-01-01" }), today), "Late");
  assert.equal(planState(r("AC-1", { impl_status: "Implemented", planned_date: "2026-01-01" }), today), null);
  assert.equal(planState(r("AC-1", { control_type: "Common" }), today), null, "the provider's plan");
  assert.equal(planState(r("AC-1", { included: 0 }), today), null, "tailored out");
});

test("summary and reminder", () => {
  const s = planSummary([r("AC-1", { planned_date: "2026-11-01" }), r("AC-2", { planned_date: "2026-12-20" }), r("AC-3"), r("AC-4", { planned_date: "2027-06-01" }), r("AC-5", { impl_status: "Implemented" })], today);
  assert.deepEqual(s, { pending: 4, late: ["AC-1"], dueSoon: ["AC-2"], noDate: ["AC-3"], scheduled: 1 });
  const rem = planReminder({ id: 4, name: "Demo" }, s)!;
  assert.deepEqual([rem.urgency, rem.kind, rem.path, rem.roles], ["Overdue", "Schedule", "/systems/4/controls?plan=late", ["ISSO", "ISSM", "SO"]]);
  assert.match(rem.title, /^1 control\(s\) past their planned implementation date \(AC-1\); 1 planned within 30 days \(AC-2\)\./);
  assert.equal(planReminder({ id: 4, name: "Demo" }, { ...s, late: [], dueSoon: [] }), null, "undated ones are left to next actions");
  assert.equal(planReminder({ id: 4, name: "Demo" }, { ...s, late: [] })!.urgency, "Due soon");
});

test("My work: an owned control past its planned date comes first", () => {
  const c = { impl: "Planned", assess: "Not Assessed", last_assessed: null, assess_frequency_days: 365 };
  assert.equal(controlNeed({ ...c, planned_date: "2026-11-01" }, today), "Past planned date");
  assert.equal(controlNeed({ ...c, planned_date: "2027-01-01" }, today), "Not implemented");
  assert.equal(controlNeed({ ...c, planned_date: "2026-11-01", control_type: "Common" }, today), "Not implemented");
  assert.equal(controlNeed(c, today), "Not implemented");
});
