import { test } from "node:test";
import assert from "node:assert/strict";
import { msOverdue, msAfterItem, msSummary, msLines, msReminder, type MsRow } from "../src/lib/poam-ms-core.ts";

const today = "2026-12-06";
const m = (o: Partial<MsRow>): MsRow => ({ poam_id: 1, weakness: "TEST weakness", due_date: "2026-12-01", status: "Pending", item_status: "Open", scheduled_completion: "2027-03-01", ...o });

test("a milestone is overdue when not done, past due, on an open item", () => {
  assert.equal(msOverdue(m({}), today), true);
  assert.equal(msOverdue(m({ due_date: today }), today), false, "due today is not overdue");
  assert.equal(msOverdue(m({ status: "Complete" }), today), false);
  assert.equal(msOverdue(m({ item_status: "Risk Accepted" }), today), false);
  assert.equal(msOverdue(m({ due_date: null }), today), false);
  assert.equal(msAfterItem(m({ due_date: "2027-04-01" })), true);
  assert.equal(msAfterItem(m({ due_date: "2027-03-01" })), false);
  assert.equal(msAfterItem(m({ due_date: "2027-04-01", scheduled_completion: null })), false);
});

test("summary per item, oldest first, with lines and a reminder", () => {
  const s = msSummary([
    m({ poam_id: 2, weakness: "Patch", due_date: "2026-11-20" }), m({ poam_id: 2, weakness: "Patch", due_date: "2026-10-01" }),
    m({ poam_id: 5, weakness: "Scan", due_date: "2026-11-01" }), m({ poam_id: 7, weakness: "Later", due_date: "2027-06-01" }),
  ], today);
  assert.deepEqual(s.overdue.map((x) => [x.poam_id, x.n, x.oldest]), [[2, 2, "2026-10-01"], [5, 1, "2026-11-01"]]);
  assert.equal(s.milestones, 3);
  assert.deepEqual(s.after.map((x) => x.poam_id), [7]);
  assert.deepEqual(msLines(s), ["3 POA&M milestones are overdue on 2 open items (#2 Patch, #5 Scan)", "1 open POA&M item has a milestone due after the item's scheduled completion (#7 Later)"]);
  const r = msReminder({ id: 9, name: "TEST" }, s)!;
  assert.deepEqual([r.kind, r.urgency, r.due, r.path], ["POA&M", "Overdue", "2026-10-01", "/poam?system=9&ms=1"]);
  assert.match(r.title, /^3 POA&M milestones are overdue on 2 open items .*Complete them, or replan/);
  assert.equal(msReminder({ id: 9, name: "TEST" }, { overdue: [], milestones: 0, after: s.after }), null);
});
