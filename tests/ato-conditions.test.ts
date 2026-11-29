import { test } from "node:test";
import assert from "node:assert/strict";
import { conditionState, conditionSummary, splitConditions, conditionReminders, type Condition } from "../src/lib/ato-conditions-core.ts";

const c = (o: Partial<Condition>): Condition => ({ id: 1, text: "Close POA&M items 12 and 14", due_date: null, owner_id: null, status: "Open", evidence: "", closed_on: null, ...o });
const today = "2026-11-28";

test("a condition's state follows its status and due date", () => {
  assert.equal(conditionState(c({ due_date: "2026-11-20" }), today), "Overdue");
  assert.equal(conditionState(c({ due_date: "2026-12-10" }), today), "Due soon");
  assert.equal(conditionState(c({ due_date: "2027-03-01" }), today), "Open");
  assert.equal(conditionState(c({}), today), "No due date");
  assert.equal(conditionState(c({ status: "Met", due_date: "2026-01-01" }), today), "Met");
  assert.equal(conditionState(c({ status: "Waived" }), today), "Waived");
  assert.deepEqual(conditionSummary([c({ due_date: "2026-11-20" }), c({ due_date: "2026-12-10" }), c({ status: "Met" }), c({})], today), { total: 4, open: 3, overdue: 1, soon: 1, met: 1 });
});

test("a decision's conditions text becomes one condition per line", () => {
  assert.deepEqual(splitConditions("1. Close POA&M items 12 and 14 within 90 days.\n- Complete the contingency plan test\n\n  • Re-scan after patching\nok"), [
    "Close POA&M items 12 and 14 within 90 days.", "Complete the contingency plan test", "Re-scan after patching",
  ]);
});

test("overdue and due-soon conditions reach the digest and their owners", () => {
  const r = conditionReminders({ id: 3, name: "Demo" }, [c({ id: 1, due_date: "2026-11-20", owner_id: 7 }), c({ id: 2, text: "Test the IR plan", due_date: "2026-12-05" }), c({ id: 3, status: "Met", due_date: "2026-11-01" })], today);
  assert.deepEqual(r.map((x) => `${x.urgency} | ${x.title} | ${x.users ? `users ${x.users}` : x.roles.join(",")}`), [
    "Overdue | 1 condition of the authorization past due (earliest 2026-11-20): Close POA&M items 12 and 14 | ISSM,SO,AO",
    "Due soon | 1 condition of the authorization due by 2026-12-05: Test the IR plan | ISSM,SO",
    "Overdue | Assigned to you: 1 condition of the authorization (earliest 2026-11-20). | users 7",
  ]);
  assert.ok(r.every((x) => x.kind === "Authorization" && x.path === "/systems/3/authorize#conditions"));
});
