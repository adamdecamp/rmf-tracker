import { test } from "node:test";
import assert from "node:assert/strict";
import { progressState, progressPct, progressSummary, progressLines, progressReminder, type AssessRow } from "../src/lib/assess-progress-core.ts";

const today = "2026-12-06";
const a = (o: Partial<AssessRow>): AssessRow => ({ id: 1, name: "TEST SCA", status: "In Progress", start_date: "2026-11-01", end_date: "2026-12-31", scope: 10, results: 4, ...o });

test("where an assessment stands against its plan", () => {
  assert.equal(progressState(a({}), today), null, "in progress, inside its window");
  assert.equal(progressState(a({ end_date: "2026-12-01" }), today), "Past end date");
  assert.equal(progressState(a({ end_date: today }), today), null, "the end date itself is still in the window");
  assert.equal(progressState(a({ status: "Planned", start_date: "2026-12-01" }), today), "Not started");
  assert.equal(progressState(a({ status: "Planned", start_date: "2026-12-01", end_date: "2026-12-02" }), today), "Past end date", "past the end beats not started");
  assert.equal(progressState(a({ status: "Planned", start_date: null, end_date: null }), today), null, "no dates, nothing to measure");
  assert.equal(progressState(a({ status: "Complete", results: 10 }), today), null);
  assert.equal(progressState(a({ status: "Complete", results: 9, end_date: "2026-01-01" }), today), "Completed with gaps");
  assert.deepEqual([progressPct(a({})), progressPct(a({ scope: 0, results: 0 })), progressPct(a({ scope: 3, results: 5 }))], [40, 0, 100]);
});

test("lines and the reminder", () => {
  const xs = progressSummary([a({ id: 2, name: "Annual", end_date: "2026-11-30" }), a({ id: 3, name: "Change", status: "Planned", start_date: "2026-12-01" }), a({ id: 4, name: "2025", status: "Complete", results: 8 }), a({ id: 5 })], today);
  assert.deepEqual(progressLines(xs), [
    `"Annual" is still open after its end date (2026-11-30), with 6 controls in scope not yet assessed`,
    `"Change" was planned to start by now and is still marked Planned`,
    `"2025" is marked complete with 2 controls in its scope left without a result`,
  ]);
  const r = progressReminder({ id: 7, name: "TEST" }, xs)!;
  assert.deepEqual([r.kind, r.urgency, r.due, r.path, r.roles], ["Assessment", "Overdue", "2026-11-30", "/systems/7/assess", ["SCA", "ISSM"]]);
  const one = progressReminder({ id: 7, name: "TEST" }, xs.slice(1, 2))!;
  assert.deepEqual([one.urgency, one.due, one.path], ["Waiting", null, "/systems/7/assess/3"]);
  assert.equal(progressReminder({ id: 7, name: "TEST" }, []), null);
});
