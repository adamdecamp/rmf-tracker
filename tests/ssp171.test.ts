import { test } from "node:test";
import assert from "node:assert/strict";
import { entryProblems, completeness, canonical, sspRef, sspDue, draftFromControls, type SspEntry } from "../src/lib/ssp171-core.ts";
import { fwReminders } from "../src/lib/frameworks-core.ts";

const e = (o: Partial<SspEntry>): SspEntry => ({ req_id: "3.1.1", status: "", statement: "", responsible: "", provided_by: "", provider_id: null, planned_date: null, ...o });

test("what makes a plan entry incomplete", () => {
  assert.deepEqual(entryProblems(undefined), ["No implementation status."]);
  assert.deepEqual(entryProblems(e({ status: "Implemented" })), ["No description of how it is implemented."]);
  assert.deepEqual(entryProblems(e({ status: "Not applicable" })), ["Not applicable without a rationale."]);
  assert.deepEqual(entryProblems(e({ status: "Planned", statement: "Deploy MFA tokens" })), ["No planned completion date."]);
  assert.deepEqual(entryProblems(e({ status: "Partially implemented", statement: "x", planned_date: "2027-03-01", provided_by: "Shared" })), ["Provided by a service provider without naming which."]);
  assert.deepEqual(entryProblems(e({ status: "Implemented", statement: "Directory accounts with SAAR approval.", provided_by: "External service provider", provider_id: 4 })), []);
});

test("completeness counts statuses and lists what is missing", () => {
  const entries = new Map([["3.1.1", e({ status: "Implemented", statement: "x" })], ["3.1.2", e({ req_id: "3.1.2", status: "Planned", statement: "y" })]]);
  const c = completeness(["3.1.1", "3.1.2", "3.1.3"], entries);
  assert.equal(c.documented, 1);
  assert.equal(c.pct, 33);
  assert.deepEqual([c.by.Implemented, c.by.Planned], [1, 1]);
  assert.deepEqual(c.problems, [{ req: "3.1.2", problem: "No planned completion date." }, { req: "3.1.3", problem: "No implementation status." }]);
});

test("the published snapshot hashes the same whatever the key order", () => {
  assert.equal(canonical({ b: 1, a: [{ d: null, c: "x" }] }), canonical({ a: [{ c: "x", d: null }], b: 1 }));
  assert.equal(canonical({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(sspRef({ title: "DMA SSP", published_on: "2026-11-29", version: "1.2" }), "DMA SSP, 2026-11-29, version 1.2");
});

test("the plan is updated at least yearly (32 CFR 170.4)", () => {
  assert.deepEqual(sspDue(null, "2026-11-28"), { state: "None", due: null });
  assert.deepEqual(sspDue({ published_on: "2026-01-10" }, "2026-11-28"), { state: "Current", due: "2027-01-10" });
  assert.deepEqual(sspDue({ published_on: "2025-12-20" }, "2026-11-28"), { state: "Due soon", due: "2026-12-20" });
  assert.deepEqual(sspDue({ published_on: "2025-10-01" }, "2026-11-28"), { state: "Overdue", due: "2026-10-01" });
  const r = (published_on: string | null) => fwReminders({ system_id: 2, system: "S", assessments: [], plan: { rev: "r2", published_on } }, "2026-11-28").map((x) => `${x.urgency} | ${x.title}`);
  assert.deepEqual(r(null), ["Waiting | No published SP 800-171 system security plan; requirement 3.12.4 (CMMC CA.L2-3.12.4) calls for one."]);
  assert.deepEqual(r("2025-10-01"), ["Overdue | System security plan last published 2025-10-01; CMMC requires updating it at least once a year (32 CFR 170.4, CA.L2-3.12.4)."]);
  assert.deepEqual(r("2025-12-20"), ["Due soon | System security plan update due by 2026-12-20 (published 2025-12-20)."]);
  assert.deepEqual(r("2026-06-01"), []);
});

test("Rev 3 drafts come from the source controls' implementation statements", () => {
  assert.equal(draftFromControls([
    { label: "AC-2", impl_status: "Implemented", impl_statement: "  Accounts via directory.  ", included: true },
    { label: "AC-2(3)", impl_status: "Planned", impl_statement: "", included: true },
    { label: "AC-2(5)", impl_status: "Implemented", impl_statement: "Tailored out text", included: false },
  ]), "AC-2 (Implemented): Accounts via directory.");
  assert.equal(draftFromControls([]), "");
});

test("Rev 3 drafts from the Rev 2 plan: same number, plus what Rev 3 folded in", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const { requirements } = await import("../src/lib/frameworks-core.ts");
  const { rev2Sources, draftFromRev2, r2Number } = await import("../src/lib/ssp171-core.ts");
  const B = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "frameworks", "frameworks.json"), "utf8"));
  assert.equal(r2Number("03.01.01"), "3.1.1");
  assert.equal(r2Number("03.13.11"), "3.13.11");
  const map = rev2Sources(requirements(B, "r3", { withdrawn: true }), new Set(requirements(B, "r2").map((r) => r.id)));
  assert.deepEqual(map.get("03.01.01"), ["3.1.1", "3.13.3"], "Rev 3 withdrew 03.13.03 as addressed by 03.01.01");
  assert.deepEqual(map.get("03.15.02"), ["3.12.4"], "Rev 3 moved the system security plan requirement to Planning");
  assert.deepEqual(map.get("03.13.08")!.sort(), ["3.1.13", "3.13.16", "3.13.8", "3.8.6"].sort());
  assert.equal(map.has("03.12.04"), false, "withdrawn Rev 3 numbers get no draft of their own");
  assert.equal(draftFromRev2([{ r2: "3.13.8", statement: "TLS 1.2+ everywhere.", same: true }, { r2: "3.1.13", statement: "", same: false }, { r2: "3.8.6", statement: "Encrypted removable media.", same: false }]),
    "From the Rev 2 plan, 3.13.8: TLS 1.2+ everywhere.\n\nFrom the Rev 2 plan, 3.8.6 (withdrawn in Rev 3 and folded into this requirement): Encrypted removable media.");
});

test("comparing two published plans lists what changed", async () => {
  const { diffSnapshots } = await import("../src/lib/ssp171-core.ts");
  const req = (id: string, o: Record<string, string> = {}) => ({ id, status: "Implemented", statement: "x", responsible: "ISSO", provided_by: "Organization", provider: "", planned_date: "", ...o });
  const a = { system: { name: "DMA", description: "Old" }, scope: { summary: "6 CUI Assets" }, requirements: [req("3.1.1"), req("3.1.2", { status: "Planned", planned_date: "2027-01-01" })] };
  const b = { system: { name: "DMA", description: "New" }, scope: { summary: "6 CUI Assets" }, requirements: [req("3.1.1"), req("3.1.2", { statement: "Enforced by RBAC." }), req("3.1.3")] };
  assert.deepEqual(diffSnapshots(a, b).map((c) => `${c.where} | ${c.field} | ${c.before} -> ${c.after}`), [
    "System | Description | Old -> New",
    "3.1.2 | Status | Planned -> Implemented",
    "3.1.2 | Implementation | x -> Enforced by RBAC.",
    "3.1.2 | Planned completion | 2027-01-01 -> ",
    "3.1.3 | Status |  -> Implemented",
    "3.1.3 | Implementation |  -> x",
    "3.1.3 | Responsible |  -> ISSO",
    "3.1.3 | Provided by |  -> Organization",
  ]);
});
