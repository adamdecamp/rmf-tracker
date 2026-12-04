// DHS's SP 800-53 Rev. 5 baselines from DHS 4300A Attachment CC (data/dhs): counts and source, IDs in the Rev. 5 catalog,
// NIST's baselines inside DHS's (with DHS's two High exceptions), DHS's values, core controls and the guidance shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { dhsIds, dhsGuidance, isDhsBaseline, type DhsData } from "../src/lib/dhs-baselines-core.ts";

const d = JSON.parse(fs.readFileSync("data/dhs/dhs-4300a-attachment-cc.json", "utf8")) as DhsData;
const nist = (lvl: string): string[] => JSON.parse(fs.readFileSync(`data/oscal/NIST_SP-800-53_rev5_${lvl}-baseline_profile.json`, "utf8"))
  .profile.imports[0]["include-controls"][0]["with-ids"];

test("DHS baselines: counts from Attachment CC, source recorded", () => {
  assert.deepEqual([dhsIds(d, "low").length, dhsIds(d, "moderate").length, dhsIds(d, "high").length], [153, 316, 405]);
  assert.equal(d.source.sha256, "436ca49e29f8fca383f72df9c0229fb61722211be3c2829ddd180dd487e7416e");
  assert.equal(d.source.bytes, 429596);
  assert.match(d.source.url, /^https:\/\/www\.dhs\.gov\/.*Attachment%20CC/);
  for (const l of ["low", "moderate", "high"] as const) assert.equal(new Set(d.baselines[l]).size, d.baselines[l].length, `${l} has no duplicates`);
});

test("DHS baselines: every control is in the Rev. 5 catalog, and NIST's baseline is inside DHS's at each level", () => {
  const ids = new Set<string>(), withdrawn = new Set<string>();
  const walk = (cs: { id: string; props?: { name: string; value: string }[]; controls?: unknown[] }[] = []) => {
    for (const c of cs) { ids.add(c.id); if (c.props?.some((p) => p.name === "status" && p.value === "withdrawn")) withdrawn.add(c.id); walk(c.controls as never); }
  };
  for (const g of JSON.parse(fs.readFileSync("data/oscal/NIST_SP-800-53_rev5_catalog.json", "utf8")).catalog.groups) walk(g.controls);
  for (const [l, L] of [["low", "LOW"], ["moderate", "MODERATE"], ["high", "HIGH"]] as const) {
    assert.deepEqual(d.baselines[l].filter((id) => !ids.has(id) || withdrawn.has(id)), [], `${l}: current Rev. 5 controls only`);
    const missing = nist(L).filter((id) => !d.baselines[l].includes(id));
    // DHS's High leaves out AC-2(5), with its reason on the removal sheet, and SC-7(18), which its Moderate keeps.
    assert.deepEqual(missing, l === "high" ? ["ac-2.5", "sc-7.18"] : [], `${l}: NIST's ${L} baseline inside DHS's`);
  }
  assert.deepEqual(d.changes.map((c) => c.removed), ["ac-2.5"]);
});

test("DHS values: read from each sheet's own columns, the shifted rows included", () => {
  assert.match(d.details.moderate["ac-2.3"].tier1!, /thirty-five \(35\) days/);
  assert.match(d.details.high["ac-2.3"].values!, /30 days for user accounts/);
  assert.match(d.details.high["ac-2.3"].assign!, /^Technology - Inactive accounts are disabled after 30 days/);
  assert.match(d.details.high["ir-4.4"].tier1!, /^IR-4 \(4\) \[System Component Specific\]/, "the shifted IR-4(4) row keeps its value");
  assert.equal(d.details.high["ir-4.4"].assign, undefined, "and doesn't take its description for a DHS value");
  assert.ok(d.baselines.moderate.includes("ac-4.8") && d.baselines.moderate.includes("ac-4.21"), "rows with no ID column are read by their sort ID");
  assert.ok(!Object.values(d.details).some((lv) => Object.values(lv).some((x) => Object.values(x).some((v) => v === "0" || /\r/.test(v!)))), "no placeholders or Windows line endings");
  assert.equal(d.core.length, 33);
  assert.ok(d.core.every((c) => d.baselines.low.includes(c.id) || d.baselines.high.includes(c.id)));
});

test("DHS guidance: only for a system on a DHS baseline, with the level's values, core and removal notes", () => {
  assert.equal(dhsGuidance(d, "nist-moderate", "ac-2"), null);
  assert.equal(dhsGuidance(d, null, "ac-2"), null);
  assert.ok(isDhsBaseline("dhs-high") && !isDhsBaseline("dhs-li-saas") && !isDhsBaseline("fedramp-high"));
  const m = dhsGuidance(d, "dhs-moderate", "ac-2.3")!;
  assert.equal(m.level, "Moderate"); assert.equal(m.inBaseline, true); assert.match(m.tier1!, /35/); assert.equal(m.values, undefined);
  const core = dhsGuidance(d, "dhs-low", "ra-5")!;
  assert.equal(core.core, true); assert.match(core.coreJustification!, /TIER/);
  const removed = dhsGuidance(d, "dhs-high", "ac-2.5")!;
  assert.equal(removed.inBaseline, false); assert.match(removed.removed!, /AC-2\(5\)/);
});
