// CMS ARS 5.2 (data/cms): counts and source, IDs in the Rev. 5 catalog, NIST's baselines inside CMS's, the levels nested,
// the HVA overlay, the part rows kept for their own text or baseline, and the guidance shown on a control.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cmsIds, cmsGuidance, isCmsBaseline, type CmsData } from "../src/lib/cms-ars-core.ts";

const d = JSON.parse(fs.readFileSync("data/cms/cms-ars-5.2.json", "utf8")) as CmsData;
const nist = (lvl: string): string[] => JSON.parse(fs.readFileSync(`data/oscal/NIST_SP-800-53_rev5_${lvl}-baseline_profile.json`, "utf8"))
  .profile.imports[0]["include-controls"][0]["with-ids"];

test("CMS ARS: counts from the 5.2 workbook, source recorded", () => {
  assert.equal(d.source.version, "5.2");
  assert.equal(Object.keys(d.controls).length, 605);
  assert.deepEqual([cmsIds(d, "low").length, cmsIds(d, "moderate").length, cmsIds(d, "high").length, d.hva.length, d.supplemental.length], [186, 443, 528, 132, 41]);
  assert.equal(d.source.sha256, "6d7881b1c186aa1df10b3e91dd7c7287b030f7aa8e61390ca83d08117987a444");
  assert.equal(d.source.bytes, 432804);
  assert.match(d.source.url, /^https:\/\/www\.cms\.gov\/files\/document\/acceptable-risk-safeguards-5-2\.xlsx$/);
  assert.deepEqual(d.noBaseline, [], "every control is in a baseline, the HVA overlay or Supplemental");
});

test("CMS ARS: current Rev. 5 controls only; NIST's baseline inside CMS's at each level; Low ⊂ Moderate ⊂ High", () => {
  const ids = new Set<string>(), withdrawn = new Set<string>();
  const walk = (cs: { id: string; props?: { name: string; value: string }[]; controls?: unknown[] }[] = []) => {
    for (const c of cs) { ids.add(c.id); if (c.props?.some((p) => p.name === "status" && p.value === "withdrawn")) withdrawn.add(c.id); walk(c.controls as never); }
  };
  for (const g of JSON.parse(fs.readFileSync("data/oscal/NIST_SP-800-53_rev5_catalog.json", "utf8")).catalog.groups) walk(g.controls);
  assert.deepEqual(Object.keys(d.controls).filter((id) => !ids.has(id) || withdrawn.has(id)), []);
  for (const [l, L] of [["low", "LOW"], ["moderate", "MODERATE"], ["high", "HIGH"]] as const)
    assert.deepEqual(nist(L).filter((id) => !d.baselines[l].includes(id)), [], `NIST ${L} inside CMS ${l}`);
  assert.deepEqual(d.baselines.low.filter((id) => !d.baselines.moderate.includes(id)), []);
  assert.deepEqual(d.baselines.moderate.filter((id) => !d.baselines.high.includes(id)), []);
  assert.ok(d.supplemental.every((id) => !d.baselines.high.includes(id) && !d.hva.includes(id)), "Supplemental controls are in no baseline");
});

test("CMS ARS: statements keep CMS's level marks; parts kept only for their own text or baseline", () => {
  assert.match(d.controls["ac-2.3"].statement, /🄼: sixty \(60\) days\n🄷: thirty \(30\) days/);
  assert.deepEqual(d.controls["ac-2.3"].levels, ["moderate", "high"]);
  assert.match(d.controls["ac-2"].parts!.find((p) => p.part === "h")!.text!, /🅅: twelve \(12\) hours/, "AC-02 h. carries values its control row doesn't");
  assert.deepEqual(d.controls["cm-2.6"].parts!.find((p) => p.part === "a")!.levels, ["supplemental"]);
  assert.ok(d.controls["ma-4.4"] && d.controls["sr-4.4"], "IDs CMS wrote without the hyphen (MA04(04), SR04(04)) are read");
  for (const [id, c] of Object.entries(d.controls)) for (const p of c.parts ?? []) {
    assert.ok(p.text || p.levels, `${id} ${p.part} adds something`);
    if (p.text) assert.ok(!c.statement.replace(/\s+/g, " ").includes(p.text.replace(/\s+/g, " ")), `${id} ${p.part} isn't already in the statement`);
  }
  assert.ok(!JSON.stringify(d.controls).includes("\\r"), "no Windows line endings");
});

test("CMS guidance: only on a CMS baseline; in or out of the level, HVA and frequencies", () => {
  assert.equal(cmsGuidance(d, "nist-moderate", "ac-2"), null);
  assert.equal(cmsGuidance(d, "dhs-moderate", "ac-2"), null);
  assert.ok(isCmsBaseline("cms-low") && !isCmsBaseline("cms-hva") && !isCmsBaseline("cnssi-low"));
  const m = cmsGuidance(d, "cms-moderate", "ac-2.3")!;
  assert.equal(m.level, "Moderate"); assert.equal(m.version, "5.2"); assert.equal(m.inBaseline, true);
  assert.equal(m.review, "Two (2) Months"); assert.equal(m.assess, "Annually (365 Days)");
  const low = cmsGuidance(d, "cms-low", "ac-2.3")!;
  assert.equal(low.inBaseline, false); assert.deepEqual(low.selectedAt, ["Moderate", "High"]);
  const hvaOnly = d.hva.find((id) => !d.baselines.high.includes(id))!;
  assert.equal(cmsGuidance(d, "cms-high", hvaOnly)!.inHva, true);
});
