import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, nextDue, reviewState, suggestedTemplates, controlCadence, TEMPLATES, type ReviewRow } from "../src/lib/reviews-core.ts";
import { reviewReminders } from "../src/lib/reminder-core.ts";

const today = "2026-11-28";
const r = (o: Partial<ReviewRow> = {}): ReviewRow => ({ id: 1, title: "Contingency plan test or exercise", control_id: "cp-4", months: 12, owner_role: "SO", last_done: "2026-01-15", first_due: null, active: 1, ...o });

test("due dates", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2026-11-28", 12), "2027-11-28");
  assert.equal(addMonths("2026-11-15", 3), "2027-02-15");
  assert.equal(nextDue(r(), today), "2027-01-15");
  assert.equal(nextDue(r({ last_done: null, first_due: "2027-03-01" }), today), "2027-03-01");
  assert.equal(nextDue(r({ last_done: null }), today), today, "never done and no start date: due now");
});

test("state", () => {
  assert.deepEqual(reviewState(r(), today), { state: "Current", due: "2027-01-15", days: 48 });
  assert.equal(reviewState(r({ last_done: "2025-12-20" }), today).state, "Due soon");
  assert.equal(reviewState(r({ last_done: "2025-11-01" }), today).state, "Overdue");
  assert.equal(reviewState(r({ last_done: null }), today).state, "Overdue", "never done");
  assert.equal(reviewState(r({ last_done: null, first_due: "2027-06-01" }), today).state, "Current", "scheduled first run");
  assert.equal(reviewState(r({ last_done: "2025-11-01", active: 0 }), today).state, "Paused");
});

test("templates follow the selected controls", () => {
  const s = suggestedTemplates(new Set(["cp-4", "cp-9", "ir-3", "ac-2"]), new Set(["ir-3"]));
  assert.deepEqual(s.map((t) => t.key), ["cp-4", "cp-9", "ac-2"], "CP-9(1) suggested when CP-9 is selected; IR-3 already tracked");
  assert.equal(new Set(TEMPLATES.map((t) => t.key)).size, TEMPLATES.length);
  const more = suggestedTemplates(new Set(["au-6", "ac-6", "pe-2", "pe-8", "cm-8", "pl-4", "sr-2"]), new Set());
  assert.deepEqual(more.map((t) => [t.key, t.months]), [["au-6", 1], ["ac-6.7", 12], ["pe-2", 12], ["pe-8", 3], ["cm-8", 12], ["pl-4", 12], ["sr-2", 12]], "audit, privilege, physical access, inventory, rules of behavior and SCRM plan reviews");
});

test("control cadence result", () => {
  assert.equal(controlCadence(r(), { done_on: "2026-01-15", outcome: "Completed" }, today).result, "Satisfied");
  const late = controlCadence(r({ last_done: "2025-10-01" }), { done_on: "2025-10-01", outcome: "Completed" }, today);
  assert.equal(late.result, "Other Than Satisfied");
  assert.match(late.finding, /overdue \(due 2026-10-01\)/);
  assert.match(controlCadence(r(), { done_on: "2026-01-15", outcome: "Not completed" }, today).finding, /not completed/);
  assert.match(controlCadence(r({ last_done: null }), null, today).evidence, /no record/);
});

test("reminders for overdue and upcoming activities", () => {
  const rows = [
    { system_id: 1, system: "DMA", ...r({ last_done: "2025-11-01" }) },
    { system_id: 1, system: "DMA", ...r({ id: 2, title: "Incident response test or exercise", owner_role: "ISSM", last_done: "2025-12-20" }) },
    { system_id: 1, system: "DMA", ...r({ id: 3, last_done: "2026-06-01" }) },
    { system_id: 1, system: "DMA", ...r({ id: 4, last_done: "2025-01-01", active: 0 }) },
  ];
  const rem = reviewReminders(rows, today);
  assert.deepEqual(rem.map((x) => [x.urgency, x.roles]), [["Overdue", ["SO", "ISSM"]], ["Due soon", ["ISSM"]]]);
  assert.match(rem[0].title, /Contingency plan test or exercise \(CP-4\) was due 2026-11-01/);
});

test("across systems: filters, activity grouping in template order", async () => {
  const { reviewMatches, reviewFilterOf, byActivity, activityOf, activityName } = await import("../src/lib/reviews-core.ts");
  const R = (state: "Overdue" | "Due soon" | "Current" | "Paused", lastOutcome: string | null = null, template_key: string | null = null) => ({ state, lastOutcome, template_key });
  const xs = [R("Overdue"), R("Due soon"), R("Current"), R("Current", "Not completed"), R("Current", "Completed")];
  const m = (f: Parameters<typeof reviewMatches>[1]) => xs.map((x) => reviewMatches(x, f));
  assert.deepEqual(m("attention"), [true, true, false, true, false]);
  assert.deepEqual(m("overdue"), [true, false, false, false, false]);
  assert.deepEqual(m("soon"), [false, true, false, false, false]);
  assert.deepEqual(m("missed"), [false, false, false, true, false]);
  assert.deepEqual(m("all"), [true, true, true, true, true]);
  assert.deepEqual([reviewFilterOf(undefined), reviewFilterOf("x"), reviewFilterOf("missed")], ["attention", "attention", "missed"]);
  assert.deepEqual([activityOf({ template_key: "ir-3" }), activityOf({ template_key: null }), activityOf({ template_key: "gone" })], ["ir-3", "custom", "custom"]);
  assert.equal(activityName("custom"), "Added by the system");
  const g = byActivity([R("Overdue", null, null), R("Current", null, "ir-3"), R("Overdue", null, "ir-3"), R("Due soon", null, "ca-2")]);
  assert.deepEqual(g.map((x) => [x.key, x.tracked, x.overdue, x.soon]), [["ca-2", 1, 0, 1], ["ir-3", 2, 1, 0], ["custom", 1, 1, 0]]);
});
