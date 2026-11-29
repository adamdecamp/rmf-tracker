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

test("Rev 3 organization-defined parameters: labels, gaps, and what they block", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const { requirements } = await import("../src/lib/frameworks-core.ts");
  const { odpsOf, odpShort, odpLabel, odpGaps } = await import("../src/lib/ssp171-core.ts");
  const B = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "frameworks", "frameworks.json"), "utf8"));
  const R3 = requirements(B, "r3");
  const all = R3.flatMap((r) => odpsOf(r.objectives));
  assert.equal(all.length, 85, "SP 800-171A Rev 3 assesses 85 parameters of the active requirements");
  assert.equal(R3.filter((r) => odpsOf(r.objectives).length).length, 50);
  assert.ok(requirements(B, "r2").every((r) => !odpsOf(r.objectives).length), "Rev 2 has none");
  const ac1 = odpsOf(R3.find((r) => r.id === "03.01.01")!.objectives);
  assert.equal(ac1.length, 6);
  assert.equal(odpShort(ac1[0].id), "03.01.01.ODP[01]");
  assert.equal(odpLabel(ac1[0].text), "The time period for account inactivity before disabling");
  assert.equal(odpLabel("the time period for an account or node to be locked is defined (if selected)."), "The time period for an account or node to be locked (if selected)");
  assert.equal(odpLabel("the frequency of event types selected for logging are reviewed and updated."), "The frequency of event types selected for logging are reviewed and updated");
  for (const o of all) assert.ok(!/ (is|are) defined/.test(odpLabel(o.text)) && /^[A-Z]/.test(odpLabel(o.text)), o.id);

  const values = new Map([[ac1[0].id, { value: "35 days" }], [ac1[1].id, { value: "  " }]]);
  const gaps = odpGaps(R3, values);
  assert.equal(gaps.get("03.01.01"), 5, "a blank value counts as missing");
  assert.equal([...gaps.values()].reduce((a, b) => a + b, 0), 84);
  assert.ok(!gaps.has("03.01.02") || odpsOf(R3.find((r) => r.id === "03.01.02")!.objectives).length > 0);

  const done = e({ req_id: "03.01.01", status: "Implemented", statement: "Directory accounts." });
  assert.deepEqual(entryProblems(done, 5), ["5 organization-defined parameters have no value."]);
  assert.deepEqual(entryProblems({ ...done, status: "Partially implemented", planned_date: "2027-01-01" }, 1), ["1 organization-defined parameter has no value."]);
  assert.deepEqual(entryProblems({ ...done, status: "Planned", planned_date: "2027-01-01" }, 5), [], "values can wait until it is implemented");
  assert.deepEqual(entryProblems({ ...done, status: "Not applicable" }, 5), []);
  const c = completeness(["03.01.01"], new Map([["03.01.01", done]]), gaps);
  assert.equal(c.documented, 0);
  assert.equal(completeness(["03.01.01"], new Map([["03.01.01", done]])).documented, 1);
});

test("comparing published Rev 3 plans lists changed parameter values", async () => {
  const { diffSnapshots } = await import("../src/lib/ssp171-core.ts");
  const req = (odps: { id: string; value: string }[]) => ({ id: "03.01.01", status: "Implemented", statement: "x", responsible: "", provided_by: "", provider: "", planned_date: "", odps });
  const a = { system: {}, scope: { summary: "" }, requirements: [req([{ id: "A.03.01.01.ODP[01]", value: "35 days" }, { id: "A.03.01.01.ODP[02]", value: "" }])] };
  const b = { system: {}, scope: { summary: "" }, requirements: [req([{ id: "A.03.01.01.ODP[01]", value: "30 days" }, { id: "A.03.01.01.ODP[02]", value: "24 hours" }])] };
  assert.deepEqual(diffSnapshots(a, b).map((c) => `${c.where} | ${c.field} | ${c.before} -> ${c.after}`), [
    "03.01.01 | Parameter ODP[01] | 35 days -> 30 days",
    "03.01.01 | Parameter ODP[02] |  -> 24 hours",
  ]);
  const old = { system: {}, scope: { summary: "" }, requirements: [{ ...req([]), odps: undefined }] };
  assert.deepEqual(diffSnapshots(old, b).map((c) => c.field), ["Parameter ODP[01]", "Parameter ODP[02]"], "a version published before parameters were recorded");
});

test("organization parameter values: identifiers, spreadsheet rows, and filling a plan", async () => {
  const { normalizeOdpId, odpFromRows, odpFill } = await import("../src/lib/ssp171-core.ts");
  assert.equal(normalizeOdpId("A.03.01.01.ODP[01]"), "A.03.01.01.ODP[01]");
  assert.equal(normalizeOdpId("03.01.01.ODP[1]"), "A.03.01.01.ODP[01]");
  assert.equal(normalizeOdpId(" 03.05.07 ODP 12 "), "A.03.05.07.ODP[12]");
  assert.equal(normalizeOdpId("03.01.01"), null);
  assert.equal(normalizeOdpId("AC-2"), null);
  const known = new Set(["A.03.01.01.ODP[01]", "A.03.01.01.ODP[02]"]);
  const r = odpFromRows([["Requirement", "ODP", "DoD value", "Source"], ["03.01.01", "03.01.01.ODP[01]", "35 days", "DoD ODP memo"], ["03.01.01", "03.01.01.ODP[02]", "", ""], ["", "03.99.01.ODP[01]", "x", ""], ["", "", "", ""]], known);
  assert.deepEqual(r, { values: [{ id: "A.03.01.01.ODP[01]", value: "35 days", source: "DoD ODP memo" }], errors: ['Row 4: "03.99.01.ODP[01]" is not an SP 800-171 Rev 3 parameter.'] });
  assert.deepEqual(odpFromRows([["Name", "Text"]], known).errors, ['Need a parameter column (such as "ODP") and a "Value" column in the first row.']);
  const fill = odpFill(["A.03.01.01.ODP[01]", "A.03.01.01.ODP[02]", "A.03.01.01.ODP[03]"], new Map([["A.03.01.01.ODP[01]", { value: "30 days" }], ["A.03.01.01.ODP[02]", { value: " " }]]), new Map([["A.03.01.01.ODP[01]", { value: "35 days" }], ["A.03.01.01.ODP[02]", { value: "24 hours" }]]));
  assert.deepEqual(fill, [{ id: "A.03.01.01.ODP[02]", value: "24 hours" }], "only blanks are filled; the system's own values stay");
});

test("comparing published plans lists changes to the cryptography protecting CUI", async () => {
  const { diffSnapshots } = await import("../src/lib/ssp171-core.ts");
  const c = (o: Record<string, string>) => ({ name: "Portal TLS", algorithms: "TLS 1.3", module: "OpenSSL 3.0", validation: "FIPS 140-3", cmvp_cert: "4282", cert_status: "Active", ...o });
  const base = { system: {}, scope: { summary: "" }, requirements: [] };
  const a = { ...base, crypto: [c({}), c({ name: "Backups", module: "VendorBackup 7", validation: "Not validated", cmvp_cert: "", cert_status: "" })] };
  const b = { ...base, crypto: [c({ cert_status: "Historical" }), c({ name: "Disk", module: "BitLocker", cmvp_cert: "4536" })] };
  assert.deepEqual(diffSnapshots(a, b).map((x) => `${x.field} | ${x.before} -> ${x.after}`), [
    "Portal TLS | TLS 1.3; OpenSSL 3.0, FIPS 140-3, CMVP 4282, Active -> TLS 1.3; OpenSSL 3.0, FIPS 140-3, CMVP 4282, Historical",
    "Disk |  -> BitLocker, FIPS 140-3, CMVP 4536, Active",
    "Backups | VendorBackup 7, Not validated -> ",
  ]);
  assert.deepEqual(diffSnapshots({ ...base }, b), [], "a version published before the section is not compared");
});
