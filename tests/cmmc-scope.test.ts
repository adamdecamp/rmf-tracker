import { test } from "node:test";
import assert from "node:assert/strict";
import { rule, gaps, summary, summaryLine, espTreatment, CATEGORIES, type ScopeAsset } from "../src/lib/cmmc-scope-core.ts";
import { fwReminders } from "../src/lib/frameworks-core.ts";

const asset = (id: number, category: string, o: Partial<ScopeAsset> = {}): ScopeAsset => ({ id, name: `asset-${id}`, kind: "Hardware", category, specialized: "", note: "", diagram: 0, ...o });

test("each category's place in the scope follows 32 CFR 170.19 at each level", () => {
  assert.deepEqual(CATEGORIES.map((c) => rule(2, c).inScope), [true, true, true, true, false, null], "Level 2: Table 3; FCI-only is not a Level 2 category");
  assert.deepEqual(CATEGORIES.map((c) => rule(1, c).inScope), [true, null, null, false, false, true], "Level 1: FCI assets in scope; specialized and out-of-scope assets out");
  assert.match(rule(2, "Contractor Risk Managed Asset").assessment, /not assessed against other requirements; questions can prompt a limited check/);
  assert.match(rule(3, "Contractor Risk Managed Asset").assessment, /^Treated as a CUI Asset/, "Table 5 folds CRMAs into CUI Assets");
  assert.match(rule(2, "Specialized Asset").assessment, /not assessed against other CMMC requirements/);
  assert.match(rule(3, "Specialized Asset").assessment, /intermediary devices/);
  assert.match(rule(2, "Security Protection Asset").assessment, /relevant to the capabilities provided/);
  assert.deepEqual(rule(1, "Out-of-Scope Asset").organization, [], "Level 1 out-of-scope assets need no documentation");
  assert.deepEqual(rule(2, "Out-of-Scope Asset").organization, ["Prepare to justify why the asset cannot process, store, or transmit CUI."]);
});

test("scoping gaps: missing category, diagram, specialized kind, justification and SSP treatment", () => {
  const assets = [
    asset(1, ""),
    asset(2, "CUI Asset", { diagram: 1 }),
    asset(3, "CUI Asset"),
    asset(4, "Out-of-Scope Asset"),
    asset(5, "Out-of-Scope Asset", { note: "Air-gapped lab printer; no network path to the enclave." }),
    asset(6, "Specialized Asset", { diagram: 1 }),
    asset(7, "Contractor Risk Managed Asset", { diagram: 1 }),
    asset(8, "FCI Asset"),
  ];
  assert.deepEqual(gaps(2, assets).map((g) => `${g.id}: ${g.gap}`), [
    "1: No CMMC asset category.",
    "3: Not marked as shown in the network diagram of the CMMC Assessment Scope.",
    "4: No justification for why it cannot process, store, or transmit CUI.",
    "6: Say which kind of Specialized Asset it is (IoT, IIoT, OT, GFE, restricted information system or test equipment).",
    "6: Its treatment in the SSP is not described.",
    "7: Its treatment in the SSP is not described; the assessor relies on that documentation to leave it unassessed.",
    "8: Level 2 has no FCI-only category: decide whether the asset handles CUI, protects in-scope assets, or is out of scope.",
  ]);
  assert.deepEqual(gaps(1, assets).map((g) => g.id), [1, 7], "Level 1 asks only for a category that decides FCI handling");
  assert.ok(!gaps(3, assets).some((g) => g.id === 7 && /relies on that documentation/.test(g.gap)), "at Level 3 a CRMA is a CUI Asset and is assessed");
  const s = summary(2, assets);
  assert.equal(s.inScope, 4, "the FCI-only asset needs a Level 2 category before it counts");
  assert.equal(s.uncategorized, 1);
  assert.equal(summaryLine(s), "2 CUI Assets, 1 Contractor Risk Managed Asset, 1 Specialized Asset, 2 Out-of-Scope Assets, 1 FCI Asset, 1 not categorized");
  assert.equal(summaryLine(summary(2, [])), "No assets recorded");
});

test("external service providers follow Tables 4 and 6", () => {
  let t = espTreatment({ csp: true, data: "CUI", fedramp: "Unknown", crm: false });
  assert.equal(t.esp, true);
  assert.match(t.treatment, /must meet the FedRAMP requirements in 48 CFR 252\.204-7012/);
  assert.equal(t.problems.length, 2);
  t = espTreatment({ csp: true, data: "CUI", fedramp: "FedRAMP Moderate equivalent", crm: true });
  assert.deepEqual(t.problems, []);
  assert.match(espTreatment({ csp: false, data: "CUI", fedramp: "", crm: true }).treatment, /assessed as part of your assessment/);
  assert.match(espTreatment({ csp: true, data: "Security Protection Data only", fedramp: "", crm: true }).treatment, /assessed as Security Protection Assets/);
  assert.deepEqual(espTreatment({ csp: false, data: "Neither", fedramp: "", crm: false }), { esp: false, treatment: "Not an External Service Provider under CMMC: it does not process CUI or security protection data.", problems: [] });
  assert.equal(espTreatment({ csp: false, data: "", fedramp: "", crm: false }).esp, null);
});

test("scoping gaps reach the digest when a CMMC level is required", () => {
  const r = fwReminders({ system_id: 4, system: "Lab", assessments: [], scope: { level: 2, gaps: 3, espProblems: 1 } }, "2026-11-28");
  assert.deepEqual(r.map((x) => `${x.urgency} | ${x.title} | ${x.path}`), [
    "Waiting | CMMC scope (Level 2 rules): 3 scoping gaps and 1 service provider issue to resolve before an assessment (32 CFR 170.19). | /systems/4/frameworks/scope",
  ]);
  assert.deepEqual(fwReminders({ system_id: 4, system: "Lab", assessments: [], scope: { level: 2, gaps: 0, espProblems: 0 } }, "2026-11-28"), []);
});
