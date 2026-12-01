// CNSSI 1253 baselines from Appendix D (2022), bundled in data/cnssi: per-objective selection, and agreement with the
// single-level data RAMP used before (the DoD ZT dataset's NSS column).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cnssiSelect, cnssiUniform, cnssiAdded, cnssiWhy, type CnssiData } from "../src/lib/cnssi-core.ts";

const d = JSON.parse(fs.readFileSync("data/cnssi/cnssi-1253-2022-baselines.json", "utf8")) as CnssiData;
const zt = JSON.parse(fs.readFileSync("data/zt/zt-overlays.json", "utf8")).nss as Record<string, [string]>;
const ztId = (k: string) => k.toLowerCase().replace(/\((\d+)\)/, ".$1");

test("CNSSI 1253 data: 573 controls, source recorded, inferred rows named", () => {
  assert.equal(Object.keys(d.controls).length, 573);
  assert.equal(d.source.sha256, "d876741dfb78c54cf21e1f8f966475bddb9df0d3fc8e935e5350862c246d1180");
  assert.equal(d.source.released, "2022-08-01");
  assert.deepEqual(Object.keys(d.source.inferred), ["sc-18.2", "sc-18.3"]);
  for (const [id, r] of Object.entries(d.controls)) for (const s of [r.c, r.i, r.a]) assert.match(s, /^[X+-]{3}$/, id);
});

test("CNSSI 1253 single-level baselines match the data RAMP used before, level by level", () => {
  for (const [lvl, max] of [["Low", 0], ["Moderate", 1], ["High", 2]] as const) {
    const before = new Set(Object.entries(zt).filter(([, v]) => "LMH".indexOf(v[0]) <= max).map(([k]) => ztId(k)));
    assert.deepEqual(new Set(cnssiUniform(d, lvl)), before, lvl);
  }
});

test("CNSSI 1253 by C/I/A: the union of what each objective needs at its own level", () => {
  const low = new Set(cnssiUniform(d, "Low")), high = new Set(cnssiUniform(d, "High"));
  const mll = new Set(cnssiSelect(d, { c: "Moderate", i: "Low", a: "Low" }));
  assert.ok(mll.has("ac-2.1") && !low.has("ac-2.1"), "AC-2(1) is selected for Moderate confidentiality, not at all-Low");
  for (const id of low) assert.ok(mll.has(id), `${id}: a higher level keeps the lower level's controls`);
  for (const id of mll) assert.ok(high.has(id), `${id}: within the High baseline`);
  assert.ok(low.size < mll.size && mll.size < high.size);
  assert.equal(d.controls["sc-10"].a, "---", "SC-10 is a confidentiality and integrity control");
  assert.ok(!cnssiSelect(d, { c: "Low", i: "Low", a: "High" }).includes("sc-10.1"));
  assert.ok(cnssiAdded(d, { c: "Low", i: "Low", a: "Low" }).includes("ac-2.5"), "AC-2(5) is added for NSS at Low");
});

test("CNSSI 1253 why: names the objectives whose level selects a control, with the mark", () => {
  const ac21 = d.controls["ac-2.1"];
  assert.ok(ac21);
  const why = cnssiWhy(ac21, { c: "Moderate", i: "Low", a: "Low" });
  assert.ok(why.some((w) => w.obj === "Confidentiality" && w.level === "Moderate"));
  assert.ok(why.every((w) => w.mark === "X" || w.mark === "+"));
  assert.deepEqual(cnssiWhy(ac21, { c: "Low", i: "Low", a: "Low" }), []);
  // Uncategorized objectives count as not selecting; unknown controls select nothing.
  assert.deepEqual(cnssiWhy(ac21, { c: null, i: null, a: null }), []);
  assert.deepEqual(cnssiWhy(undefined, { c: "High", i: "High", a: "High" }), []);
  // Agrees with cnssiSelect for every control at a mixed categorization.
  const cia = { c: "High", i: "Moderate", a: "Low" } as const;
  const sel = new Set(cnssiSelect(d, cia));
  for (const [id, r] of Object.entries(d.controls)) assert.equal(cnssiWhy(r, cia).length > 0, sel.has(id), id);
});
