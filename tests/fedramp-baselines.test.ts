// FedRAMP Rev. 5 legacy baselines bundled from FedRAMP's Security Controls Baseline workbook: counts, IDs in the
// Rev. 5 catalog, NIST's baselines contained in FedRAMP's, and the LI-SaaS tailoring rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fedrampIds, fedrampGuidance, fedrampToOscal, liSaasAction, type FedrampData } from "../src/lib/fedramp-baselines-core.ts";

const d = JSON.parse(fs.readFileSync("data/fedramp/fedramp-rev5-legacy-baselines.json", "utf8")) as FedrampData;

function catalogIds(): Set<string> {
  const ids = new Set<string>();
  const walk = (cs: { id: string; controls?: unknown[] }[] = []) => { for (const c of cs) { ids.add(c.id); walk(c.controls as never); } };
  const cat = JSON.parse(fs.readFileSync("data/oscal/NIST_SP-800-53_rev5_catalog.json", "utf8")).catalog;
  for (const g of cat.groups) walk(g.controls);
  return ids;
}
const nist = (lvl: string): string[] => JSON.parse(fs.readFileSync(`data/oscal/NIST_SP-800-53_rev5_${lvl}-baseline_profile.json`, "utf8"))
  .profile.imports[0]["include-controls"][0]["with-ids"];

test("FedRAMP baselines: counts from the workbook, source recorded, legacy notice kept", () => {
  assert.deepEqual([d.baselines.low.length, d.baselines.moderate.length, d.baselines.high.length, d.baselines["li-saas"].length], [156, 323, 410, 156]);
  assert.equal(d.source.sha256, "aff2fa5eebd556ebed2a6d9eb562554967870780e9b3f85234ae1aabffe8156b");
  assert.match(d.notice, /^LEGACY NOTICE .*FedRAMP Consolidated Rules for 2026/);
  for (const l of ["low", "moderate", "high"] as const) assert.equal(new Set(d.baselines[l]).size, d.baselines[l].length, `${l} has no duplicates`);
});

test("FedRAMP baselines: every control is in the Rev. 5 catalog and contains NIST's baseline at the same level", () => {
  const cat = catalogIds();
  for (const l of ["low", "moderate", "high"] as const) {
    assert.deepEqual(d.baselines[l].filter((id) => !cat.has(id)), [], `${l} IDs in the catalog`);
    const fr = new Set(d.baselines[l]);
    assert.deepEqual(nist(l.toUpperCase()).filter((id) => !fr.has(id)), [], `NIST ${l} inside FedRAMP ${l}`);
  }
  assert.deepEqual(d.baselines["li-saas"].map((r) => r.id).sort(), [...d.baselines.low].sort(), "LI-SaaS tailors the Low baseline");
});

test("FedRAMP LI-SaaS: controls tailored FED or NSO alone are left out, combined actions stay", () => {
  const ids = fedrampIds(d, "li-saas");
  assert.equal(ids.length, 156 - 3 - 11);
  const fed = d.baselines["li-saas"].find((r) => r.action === "FED")!.id;
  assert.ok(!ids.includes(fed));
  const combined = d.baselines["li-saas"].find((r) => r.action === "NSO, Attest")!.id;
  assert.ok(ids.includes(combined)); assert.equal(liSaasAction(d, combined), "NSO, Attest");
  assert.equal(liSaasAction(d, "ac-2.1"), null);
  assert.deepEqual(fedrampIds(d, "high"), d.baselines.high);
  assert.equal(fedrampToOscal("AC-2 (1)"), "ac-2.1"); assert.equal(fedrampToOscal("SR-12"), "sr-12");
  assert.throws(() => fedrampToOscal("AC-2a"));
});

test("FedRAMP guidance per control: values, ConMon and requirements by level; LI-SaaS uses Low plus its tailoring", () => {
  assert.equal(fedrampGuidance(d, "nist-moderate", "ac-2"), null);
  assert.equal(fedrampGuidance(d, null, "ac-2"), null);
  const m = fedrampGuidance(d, "fedramp-moderate", "ac-2")!;
  assert.equal(m.level, "Moderate"); assert.ok(m.inBaseline);
  assert.match(m.params!, /AC-2 \(j\) \[quarterly for privileged access/);
  assert.match(m.conmon!, /quarterly/);
  assert.match(fedrampGuidance(d, "fedramp-high", "ac-2")!.params!, /monthly for privileged/);
  const li = fedrampGuidance(d, "fedramp-li-saas", "ac-2")!;
  assert.deepEqual([li.level, li.tailoring, li.params], ["Tailored LI-SaaS", "Document and Assess", d.details.low["ac-2"].params]);
  const combo = d.baselines["li-saas"].find((r) => r.action === "NSO, Attest")!;
  const g = fedrampGuidance(d, "fedramp-li-saas", combo.id)!;
  assert.equal(g.tailoringMeaning, `${d.tailoringKey.NSO} ${d.tailoringKey.Attest}`);
  const fed = d.baselines["li-saas"].find((r) => r.action === "FED")!;
  assert.equal(fedrampGuidance(d, "fedramp-li-saas", fed.id)!.inBaseline, false);
  assert.equal(fedrampGuidance(d, "fedramp-low", "ac-2.1")!.inBaseline, false, "AC-2(1) isn't in Low");
  assert.equal(Object.keys(d.details.high).length > 200, true);
});
