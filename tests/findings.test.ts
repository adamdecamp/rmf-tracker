import { test } from "node:test";
import assert from "node:assert/strict";
import { untrackedState, regressions, findingSummary, findingLines, findingReminder, type ResultRow } from "../src/lib/findings-core.ts";

test("only an open, ongoing or risk-accepted POA&M item tracks a finding (CA-5)", () => {
  const r = (poam: string | null) => untrackedState({ control_id: "si-2", label: "SI-2", poam });
  assert.equal(r(null), "No POA&M");
  assert.equal(r(""), "No POA&M");
  assert.equal(r("Completed"), "POA&M closed");
  assert.equal(r("Completed,Open"), null);
  assert.equal(r("Ongoing"), null);
  assert.equal(r("Risk Accepted"), null);
});

const res = (control_id: string, result: string, day: string, assessment_id: number): ResultRow => ({ control_id, label: control_id.toUpperCase(), result, day, assessment: `A${assessment_id}`, assessment_id });

test("a regression is Satisfied in an earlier assessment and Other Than Satisfied in the latest", () => {
  const rows = [
    res("ac-2", "Satisfied", "2025-01-10", 1), res("ac-2", "Other Than Satisfied", "2026-01-10", 2),
    res("ac-3", "Other Than Satisfied", "2025-01-10", 1), res("ac-3", "Other Than Satisfied", "2026-01-10", 2),
    res("ac-6", "Other Than Satisfied", "2025-01-10", 1), res("ac-6", "Satisfied", "2026-01-10", 2),
    res("au-2", "Other Than Satisfied", "2026-02-01", 3),
    // Re-scored within one assessment: compared with the assessment before, not the earlier score in the same one.
    res("au-6", "Satisfied", "2025-01-10", 1), res("au-6", "Satisfied", "2026-01-10", 2), res("au-6", "Other Than Satisfied", "2026-01-11", 2),
  ];
  assert.deepEqual(regressions(rows).map((r) => [r.label, r.was, r.now, r.assessment]), [["AC-2", "2025-01-10", "2026-01-10", "A2"], ["AU-6", "2025-01-10", "2026-01-11", "A2"]]);
});

test("lines and the reminder name the controls", () => {
  const s = findingSummary(
    [{ control_id: "si-2", label: "SI-2", poam: null }, { control_id: "ra-5", label: "RA-5", poam: "Completed" }, { control_id: "cm-6", label: "CM-6", poam: "Open" }],
    [res("ac-2", "Satisfied", "2025-01-10", 1), res("ac-2", "Other Than Satisfied", "2026-01-10", 2)]);
  assert.equal(s.ots, 3);
  assert.deepEqual(findingLines(s), [
    "1 control assessed Other Than Satisfied has no POA&M item (SI-2)",
    "1 control is still Other Than Satisfied with its POA&M item closed (RA-5)",
    "1 control assessed Satisfied before is now Other Than Satisfied (AC-2)",
  ]);
  const r = findingReminder({ id: 7, name: "TEST" }, s)!;
  assert.equal(r.path, "/systems/7/controls?finding=untracked");
  assert.deepEqual(r.roles, ["ISSM", "ISSO"]);
  assert.doesNotMatch(r.title, /Satisfied before/, "regressions alone stay on the pages");
  assert.match(r.title, /\(CA-5\)\.$/);
  assert.equal(findingReminder({ id: 7, name: "TEST" }, { ots: 1, untracked: [], regressed: s.regressed }), null);
});
