import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRows, planImport, normResult, readMeta, key, type Current, type ScopeControl } from "../src/lib/assess-workbook-core.ts";

const scope: ScopeControl[] = [{ id: "ac-2", label: "AC-2", title: "Account Management", objectives: [{ id: "ac-2_obj.a", label: "AC-02a.", text: "account types are defined" }] }];
const cur = (o: Partial<Current> = {}): Current => ({ result: "Satisfied", methods: "Examine", evidence: "", finding: "", severity: null, assessed_at: "2026-11-20 10:00:00", ...o });
const ctx = (current = new Map<string, Current>(), o: Partial<Parameters<typeof planImport>[1]> = {}) => ({ scope: new Map([["ac-2", new Set(["ac-2_obj.a"])]]), labels: new Map([["ac-2", "AC-2"]]), current, exportedAt: "2026-11-25 09:00:00", overwrite: false, ...o });
const row = (k: string, result: string, extra: Partial<{ methods: string; evidence: string; finding: string; severity: string; was: string }> = {}) =>
  [k, "", "", "", result, extra.methods ?? "", extra.evidence ?? "", extra.finding ?? "", extra.severity ?? "", extra.was ?? ""];

test("building rows", () => {
  const rows = buildRows(scope, new Map([[key("ac-2", "ac-2_obj.a"), cur()]]));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].slice(0, 5), ["ac-2|", "AC-2", "", "Account Management (whole control)", ""]);
  assert.equal(rows[1][4], "Satisfied");
  assert.equal(rows[1][9], "Satisfied");
});

test("normalizing results", () => {
  assert.equal(normResult("OTS"), "Other Than Satisfied");
  assert.equal(normResult(" n/a "), "Not Applicable");
  assert.equal(normResult("satisfied"), "Satisfied");
  assert.equal(normResult("Clear"), "clear");
  assert.equal(normResult(""), null);
  assert.equal(normResult("maybe"), undefined);
});

test("planning an import", () => {
  const p = planImport([
    row("ac-2|", "Satisfied", { methods: "examine, test" }),
    row("ac-2|ac-2_obj.a", "", {}),
  ], ctx());
  assert.deepEqual(p.changes.map((c) => [c.objective, c.action, c.result, c.methods]), [["", "create", "Satisfied", "Examine, Test"]]);
  assert.equal(p.skippedBlank, 1);
  // Unchanged rows are counted, not rewritten.
  assert.equal(planImport([row("ac-2|", "Satisfied", { methods: "Examine" })], ctx(new Map([["ac-2|", cur()]]))).unchanged, 1);
});

test("errors reject bad rows", () => {
  const p = planImport([
    row("ac-3|", "Satisfied"), row("ac-2|", "maybe"), row("ac-2|ac-2_obj.a", "OTS"),
    row("ac-2|ac-2_obj.a", "Satisfied", { methods: "Guess" }),
  ], ctx());
  assert.equal(p.errors.length, 4);
  assert.match(p.errors[0], /Row 2: "ac-3\|" is not part/);
  assert.match(p.errors[1], /unknown result "maybe"/);
  assert.match(p.errors[2], /no finding/);
  assert.match(planImport([row("ac-2|ac-2_obj.a", "OTS")], ctx(new Map(), { labels: new Map([["ac-2", "AC-2"], ["ac-2|ac-2_obj.a", "AC-2 AC-02a."]]) })).errors[0], /AC-2 AC-02a. is Other/);
  assert.match(p.errors[3], /appears more than once/);
  assert.match(planImport([row("ac-2|", "Satisfied", { severity: "Huge" })], ctx()).errors[0], /severity/);
});

test("conflicts with changes made in the app after export", () => {
  const later = new Map([["ac-2|", cur({ result: "Other Than Satisfied", finding: "x", assessed_at: "2026-11-26 08:00:00" })]]);
  const p = planImport([row("ac-2|", "Satisfied", { was: "Satisfied" })], ctx(later));
  assert.equal(p.changes.length, 0);
  assert.match(p.conflicts[0], /changed to Other Than Satisfied in the app after this workbook was exported/);
  assert.equal(planImport([row("ac-2|", "Satisfied", { was: "Satisfied" })], ctx(later, { overwrite: true })).changes[0].action, "update");
  // Cleared in the app after export.
  assert.match(planImport([row("ac-2|", "Satisfied", { was: "Satisfied" })], ctx()).conflicts[0] ?? "", /cleared in the app/);
  // Clearing through the workbook.
  assert.equal(planImport([row("ac-2|", "Clear", { was: "Satisfied" })], ctx(new Map([["ac-2|", cur()]]))).changes[0].action, "clear");
});

test("reading the About sheet", () => {
  assert.deepEqual(readMeta([["Assessment ID:", "7"], ["Exported (UTC):", "2026-11-25 09:00:00"]]), { assessmentId: 7, exportedAt: "2026-11-25 09:00:00" });
});

test("an edit in the app after export conflicts even when the result itself is unchanged", () => {
  // Exported with the app's result saved at 10:00; someone then corrected the evidence in the app at 11:00.
  const exportedRow = (evidence: string) => [...row("ac-2|", "Satisfied", { methods: "Examine", evidence, was: "Satisfied" }), "2026-11-20 10:00:00"];
  const edited = new Map([["ac-2|", cur({ evidence: "Corrected in the app", assessed_at: "2026-11-25 11:00:00" })]]);
  const p = planImport([exportedRow("Old evidence")], ctx(edited));
  assert.equal(p.changes.length, 0, "the app's evidence is not overwritten");
  assert.match(p.conflicts[0], /AC-2: edited in the app after this workbook was exported/);
  assert.equal(planImport([exportedRow("Old evidence")], ctx(edited, { overwrite: true })).changes[0].action, "update", "overwrite still replaces it");
  // Unchanged in the app since export: the workbook's edit applies.
  const same = new Map([["ac-2|", cur()]]);
  assert.equal(planImport([exportedRow("New evidence")], ctx(same)).changes[0].action, "update");
});
