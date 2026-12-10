import { test } from "node:test";
import assert from "node:assert/strict";
import { resultSheetChanges, compareResults, type ResultValues } from "../src/lib/profile-assess-core.ts";
import { reassessState } from "../src/lib/applicability-core.ts";
import { cellDate } from "../src/lib/xlsx-read-core.ts";

const cur = (o: Partial<ResultValues> = {}): ResultValues => ({ result: "Not assessed", implementation: "Not recorded", evidence: "Not collected", evidence_ref: "", evidence_on: "", remediation: "None", justification: "", note: "", ...o });

test("results sheet: the exported columns, banner and summary lines skipped; every problem reported; unchanged rows left alone", () => {
  const rows = [["CUI"], ["TEST: profile, Organization"], ["readiness"], [],
    ["Requirement", "Title", "Result", "Implementation", "Evidence", "Evidence Reference", "Evidence Collected", "Remediation", "Not Applicable Because", "Note"],
    ["R1", "t", "satisfied", "Implemented", "Reviewed", "TEST-1", "2026-11-01", "None", "", ""],
    ["R2", "t", "Not assessed", "Not recorded", "Not collected", "", "", "None", "", ""],
    ["R3", "t", "Not applicable", "", "", "", "", "", "", ""],
    ["R9", "t", "Satisfied", "", "", "", "", "", "", ""]];
  const current = new Map([["R1", cur()], ["R2", cur()], ["R3", cur()]]);
  const r = resultSheetChanges(rows, current, cellDate, "2026-11-30");
  assert.deepEqual(r.errors, ["Row 8 (R3): Not applicable needs its justification (why the requirement is out of scope)."]);
  assert.equal(r.changes.length, 2); assert.equal(r.unchanged, 1); assert.deepEqual(r.unknown, ["R9"]);
  assert.deepEqual(r.changes[0], { ref: "R1", values: cur({ result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "TEST-1", evidence_on: "2026-11-01" }) });
  const bad = resultSheetChanges([["Requirement", "Result", "Evidence Collected"], ["R1", "Maybe", "2027-01-01"]], current, cellDate, "2026-11-30");
  assert.equal(bad.errors.length, 2); assert.match(bad.errors[0], /result "Maybe" is not one of/); assert.match(bad.errors[1], /in the future/);
  // A sheet with only Requirement and Result keeps every other recorded value.
  const keep = resultSheetChanges([["Requirement", "Result"], ["R1", "Satisfied"]], new Map([["R1", cur({ note: "kept", evidence_ref: "X" })]]), cellDate, "2026-11-30");
  assert.deepEqual(keep.changes[0].values, cur({ result: "Satisfied", note: "kept", evidence_ref: "X" }));
  assert.throws(() => resultSheetChanges([["ID", "Status"]], current, cellDate, "2026-11-30"), /No header row with Requirement and Result/);
});

test("comparing assessments: improved and worsened only among graded results; other differences are changes", () => {
  const c = compareResults(
    [{ ref: "A", result: "Not satisfied" }, { ref: "B", result: "Satisfied" }, { ref: "C", result: "Not assessed" }, { ref: "D", result: "Satisfied" }, { ref: "OLD", result: "Satisfied" }],
    [{ ref: "A", result: "Partially satisfied" }, { ref: "B", result: "Not satisfied" }, { ref: "C", result: "Satisfied" }, { ref: "D", result: "Satisfied" }, { ref: "NEW", result: "Not assessed" }]);
  assert.deepEqual(c.rows.map((r) => [r.ref, r.change]), [["A", "Improved"], ["B", "Worsened"], ["C", "Changed"], ["D", "Same"], ["NEW", "New"], ["OLD", "Removed"]]);
  assert.deepEqual(c.summary, { improved: 1, worsened: 1, changed: 1, same: 1, added: 1, removed: 1 });
});

test("reassessment cadence: never assessed, overdue, due within 30 days; nothing without an interval or when it doesn't apply", () => {
  const t = "2026-11-30";
  assert.deepEqual(reassessState({ decision: "Applies", months: 12, lastCompleted: null }, t), { state: "Never assessed", due: null });
  assert.deepEqual(reassessState({ decision: "Applies", months: 12, lastCompleted: "2025-10-01 10:00:00" }, t), { state: "Overdue", due: "2026-10-01" });
  assert.deepEqual(reassessState({ decision: "Applies", months: 12, lastCompleted: "2025-12-15" }, t), { state: "Due soon", due: "2026-12-15" });
  assert.equal(reassessState({ decision: "Applies", months: 12, lastCompleted: "2026-06-01" }, t), null);
  assert.equal(reassessState({ decision: "Does not apply", months: 12, lastCompleted: null }, t), null);
  assert.equal(reassessState({ decision: "Applies", months: null, lastCompleted: null }, t), null);
  // A month-end completion is due at the end of the shorter month, not spilled into the next one.
  assert.deepEqual(reassessState({ decision: "Applies", months: 6, lastCompleted: "2026-05-31" }, t), { state: "Due soon", due: "2026-11-30" });
  assert.deepEqual(reassessState({ decision: "Applies", months: 6, lastCompleted: "2026-08-31" }, "2027-03-01"), { state: "Overdue", due: "2027-02-28" });
});

import { ownerSheetChanges } from "../src/lib/profile-assess-core.ts";
test("owner and due columns: named by user name or unique display name; blank clears; past due and unknown people refused", () => {
  const people = [{ id: 1, name: "Pat Lee", username: "plee" }, { id: 2, name: "Sam Roe", username: "sroe" }, { id: 3, name: "Sam Roe", username: "sroe2" }];
  const cur = new Map([["R1", { owner_id: null, due_date: null }], ["R2", { owner_id: 1, due_date: "2026-12-31" }], ["R3", { owner_id: 1, due_date: null }], ["R4", { owner_id: null, due_date: null }], ["R5", { owner_id: null, due_date: null }]]);
  const rows = [["Requirement", "Result", "Owner", "Due"], ["R1", "", "pat lee", "2027-01-15"], ["R2", "", "Pat Lee", "2026-12-31"], ["R3", "", "", ""], ["R4", "", "Sam Roe", ""], ["R5", "", "nobody", ""], ["R1x", "", "plee", ""]];
  const r = ownerSheetChanges(rows, cur, people, cellDate, "2026-11-30");
  assert.deepEqual(r.changes, [{ ref: "R1", owner_id: 1, due_date: "2027-01-15" }, { ref: "R3", owner_id: null, due_date: null }]);
  assert.equal(r.errors.length, 2); assert.match(r.errors[0], /more than one person is named "Sam Roe"; give the user name/); assert.match(r.errors[1], /"nobody" is not someone who can own work here/);
  assert.match(ownerSheetChanges([["Requirement", "Result", "Owner", "Due"], ["R1", "", "sroe", "2026-01-01"]], cur, people, cellDate, "2026-11-30").errors[0], /in the past/);
  assert.deepEqual(ownerSheetChanges([["Requirement", "Result"], ["R1", "x"]], cur, people, cellDate, "2026-11-30"), { changes: [], errors: [] }, "no Owner or Due column: nothing changes");
});
