// Changing several controls at once: what each selected control is set to, which are skipped and why, and the message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planBulk, bulkProblem, bulkMessage, providerProblem, BULK_MAX_FREQUENCY, type BulkRow } from "../src/lib/control-bulk-core.ts";

type Row = BulkRow & { impl_status: string; responsible_role: string; planned_date: string | null; assess_frequency_days: number };
const r = (label: string, o: Partial<Row> = {}): Row => ({
  control_id: label.toLowerCase(), label, control_type: "System-Specific", inherited_from: null, provider_id: null,
  impl_status: "Planned", responsible_role: "", planned_date: null, assess_frequency_days: 365, ...o,
});
const rows = [r("AC-1"), r("AC-2", { impl_status: "Implemented", responsible_role: "ISSO" }), r("AC-3", { control_type: "Common", inherited_from: 7 }), r("AC-4", { control_type: "Hybrid", provider_id: 3 })];

test("the change itself: something must be chosen, and each value is held to the single-control rules", () => {
  assert.equal(bulkProblem({}), "Choose at least one thing to change.");
  assert.equal(bulkProblem({ impl_status: "Implemented" }), null);
  assert.match(bulkProblem({ impl_status: "Done" })!, /Implementation status/);
  assert.match(bulkProblem({ planned_date: "12/31/2026" })!, /Planned completion/);
  assert.match(bulkProblem({ planned_date: "" })!, /Planned completion/);
  assert.equal(bulkProblem({ planned_date: "2027-03-01" }), null);
  for (const bad of [0, -1, 1.5, BULK_MAX_FREQUENCY + 1, Number.NaN]) assert.match(bulkProblem({ assess_frequency_days: bad })!, /Assessment frequency/, String(bad));
  assert.equal(bulkProblem({ assess_frequency_days: 1 }), null);
  assert.equal(bulkProblem({ assess_frequency_days: BULK_MAX_FREQUENCY }), null);
  assert.match(bulkProblem({ responsible_role: "x".repeat(201) })!, /Responsible role/);
  assert.equal(bulkProblem({ inherit: "own" }), null);
});

test("status, role, date and frequency are set only where they differ", () => {
  const p = planBulk(rows, ["ac-1", "ac-2"], { impl_status: "Implemented", responsible_role: "ISSO", planned_date: "2027-01-15", assess_frequency_days: 180 });
  assert.deepEqual(p.apply, [
    { control_id: "ac-1", label: "AC-1", set: { impl_status: "Implemented", responsible_role: "ISSO", planned_date: "2027-01-15", assess_frequency_days: 180 } },
    { control_id: "ac-2", label: "AC-2", set: { planned_date: "2027-01-15", assess_frequency_days: 180 } },
  ]);
  assert.deepEqual(p.skipped, []);
});

test("a control already as requested, one not on the system and a repeated id", () => {
  const p = planBulk(rows, ["ac-2", "ac-2", "zz-9"], { impl_status: "Implemented" });
  assert.deepEqual(p.apply, []);
  assert.deepEqual(p.skipped, [{ label: "AC-2", reason: "already as requested" }, { label: "ZZ-9", reason: "not selected for this system" }]);
});

test("a planned date already held, with or without a time part, is not written again", () => {
  const withDate = [r("AC-1", { planned_date: "2026-12-31" }), r("AC-2", { planned_date: "2026-12-31 00:00:00" }), r("AC-3")];
  const p = planBulk(withDate, ["ac-1", "ac-2", "ac-3"], { planned_date: "2026-12-31" });
  assert.deepEqual(p.apply, [{ control_id: "ac-3", label: "AC-3", set: { planned_date: "2026-12-31" } }]);
  assert.deepEqual(p.skipped, [{ label: "AC-1", reason: "already as requested" }, { label: "AC-2", reason: "already as requested" }]);
});

test("a Common control keeps its provider's status; other fields still apply to it", () => {
  const only = planBulk(rows, ["ac-3"], { impl_status: "Implemented" });
  assert.deepEqual(only.apply, []);
  assert.deepEqual(only.skipped, [{ label: "AC-3", reason: "inherited: its status comes from the provider" }]);
  const more = planBulk(rows, ["ac-3"], { impl_status: "Implemented", responsible_role: "CCP" });
  assert.deepEqual(more.apply, [{ control_id: "ac-3", label: "AC-3", set: { responsible_role: "CCP" } }]);
  // A Hybrid control has its own status.
  assert.deepEqual(planBulk(rows, ["ac-4"], { impl_status: "Implemented" }).apply[0].set, { impl_status: "Implemented" });
});

test("making controls system-specific clears either kind of provider, and then the status applies", () => {
  const p = planBulk(rows, ["ac-1", "ac-3", "ac-4"], { inherit: "own", impl_status: "Not Implemented" });
  assert.deepEqual(p.apply, [
    { control_id: "ac-1", label: "AC-1", set: { impl_status: "Not Implemented" } },
    { control_id: "ac-3", label: "AC-3", set: { control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Not Implemented" } },
    { control_id: "ac-4", label: "AC-4", set: { control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Not Implemented" } },
  ]);
});

test("inheriting from a provider applies only to the controls it offers, and never half changes the rest", () => {
  const offered = new Set(["ac-1", "ac-3"]);
  const p = planBulk(rows, ["ac-1", "ac-2", "ac-3", "ac-4"], { inherit: { type: "Common", provider: 7 }, responsible_role: "Enclave" }, offered);
  assert.deepEqual(p.apply, [
    { control_id: "ac-1", label: "AC-1", set: { control_type: "Common", inherited_from: 7, provider_id: null, responsible_role: "Enclave" } },
    { control_id: "ac-3", label: "AC-3", set: { responsible_role: "Enclave" } },
  ]);
  assert.deepEqual(p.skipped, [
    { label: "AC-2", reason: "the provider does not offer it as a common control" },
    { label: "AC-4", reason: "the provider does not offer it as a common control" },
  ]);
  // With no offered set (a provider offering nothing), every control is skipped.
  assert.equal(planBulk(rows, ["ac-1"], { inherit: { type: "Common", provider: 9 } }).apply.length, 0);
});

test("moving to another provider, or to Hybrid, replaces an external provider and changes the type", () => {
  const offered = new Set(["ac-3", "ac-4"]);
  const p = planBulk(rows, ["ac-3", "ac-4"], { inherit: { type: "Hybrid", provider: 8 }, impl_status: "Partially Implemented" }, offered);
  assert.deepEqual(p.apply, [
    { control_id: "ac-3", label: "AC-3", set: { control_type: "Hybrid", inherited_from: 8, provider_id: null, impl_status: "Partially Implemented" } },
    { control_id: "ac-4", label: "AC-4", set: { control_type: "Hybrid", inherited_from: 8, provider_id: null, impl_status: "Partially Implemented" } },
  ]);
  // Becoming Common in the same change leaves the status to the provider.
  const c = planBulk(rows, ["ac-4"], { inherit: { type: "Common", provider: 8 }, impl_status: "Implemented" }, offered);
  assert.deepEqual(c.apply[0].set, { control_type: "Common", inherited_from: 8, provider_id: null });
});

test("the message counts what changed and names what was skipped, by reason", () => {
  assert.equal(bulkMessage({ apply: [{ control_id: "ac-1", label: "AC-1", set: {} }], skipped: [] }), "1 control updated.");
  const p = planBulk(rows, ["ac-1", "ac-2", "ac-3", "zz-9"], { impl_status: "Implemented" });
  assert.equal(bulkMessage(p), "1 control updated. 3 skipped: AC-2 (already as requested); AC-3 (inherited: its status comes from the provider); ZZ-9 (not selected for this system).");
  const many = { apply: [], skipped: Array.from({ length: 11 }, (_, i) => ({ label: `AC-${i + 1}`, reason: "already as requested" })) };
  assert.equal(bulkMessage(many), "0 controls updated. 11 skipped: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8 and 3 more (already as requested).");
});

test("a provider must be a live common control provider, unless the control already inherits from it", () => {
  const live = { is_ccp: 1, disposed_at: null }, gone = { is_ccp: 1, disposed_at: "2026-11-01" };
  assert.equal(providerProblem(live), null);
  assert.match(providerProblem({ is_ccp: 0, disposed_at: null })!, /not a common control provider/);
  assert.match(providerProblem(undefined)!, /not a common control provider/);
  assert.match(providerProblem(gone)!, /decommissioned/, "bulk: never newly chosen");
  assert.match(providerProblem(gone, 4, 7)!, /decommissioned/, "control page: a different, decommissioned provider");
  assert.equal(providerProblem(gone, 7, 7), null, "control page: the one it already inherits from keeps saving");
});
