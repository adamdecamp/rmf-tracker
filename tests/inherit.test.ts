// Inherited controls checked against the provider's own record: state, summary, sentences and the digest reminder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inheritState, inheritSummary, inheritLines, inheritReminder, type InheritRow, type ProviderSide } from "../src/lib/inherit-core.ts";

const today = "2026-12-06";
const ok: ProviderSide = { p_included: 1, p_offered: 1, p_impl: "Implemented", p_assess: "Satisfied", p_last_assessed: "2026-06-01", p_freq: 365 };

test("state: withdrawn, not implemented, other than satisfied, overdue, or sound", () => {
  assert.equal(inheritState(ok, today), null);
  assert.equal(inheritState({ ...ok, p_offered: 0 }, today), "Withdrawn");
  assert.equal(inheritState({ ...ok, p_included: 0 }, today), "Withdrawn", "tailored out at the provider");
  assert.equal(inheritState({ p_included: null, p_offered: null, p_impl: null, p_assess: null, p_last_assessed: null, p_freq: null }, today), "Withdrawn", "no such control there");
  assert.equal(inheritState({ ...ok, p_impl: "Partially Implemented" }, today), "Not implemented");
  assert.equal(inheritState({ ...ok, p_assess: "Other Than Satisfied" }, today), "Other Than Satisfied");
  assert.equal(inheritState({ ...ok, p_last_assessed: "2025-12-05" }, today), "Assessment overdue");
  assert.equal(inheritState({ ...ok, p_last_assessed: "2025-12-06" }, today), null, "due today is not overdue");
  assert.equal(inheritState({ ...ok, p_last_assessed: null, p_assess: "Not Assessed" }, today), null, "never assessed is left to the provider's own checks");
});

test("summary, sentences and reminder", () => {
  const r = (label: string, o: Partial<ProviderSide>): InheritRow => ({ ...ok, ...o, label, provider: "Enterprise CCP" });
  const s = inheritSummary([r("AC-2", {}), r("AU-6", { p_last_assessed: "2024-01-01" }), r("SC-7", { p_offered: 0 }), r("IA-2", { p_impl: "Planned" })], today);
  assert.equal(s.inherited, 4);
  assert.deepEqual(s.problems.map((p) => [p.label, p.state]), [["SC-7", "Withdrawn"], ["IA-2", "Not implemented"], ["AU-6", "Assessment overdue"]]);
  assert.deepEqual(inheritLines(s.problems), [
    "1 inherited control is no longer offered by the provider (SC-7 from Enterprise CCP)",
    "1 inherited control is not yet implemented by the provider (IA-2 from Enterprise CCP)",
    "1 inherited control is overdue for reassessment at the provider (AU-6 from Enterprise CCP)",
  ]);
  const rem = inheritReminder({ id: 9, name: "Demo" }, s.problems)!;
  assert.deepEqual([rem.kind, rem.urgency, rem.path, rem.roles], ["Review", "Overdue", "/systems/9/controls?inherit=problem", ["ISSM", "ISSO"]]);
  assert.match(rem.title, /no longer offered.*Work it out with the provider/);
  assert.equal(inheritReminder({ id: 9, name: "Demo" }, []), null);
});
