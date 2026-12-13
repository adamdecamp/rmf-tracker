// DoD's CMMC Assessment Guide – Level 3, bundled for the Level 3 objectives: every requirement covered, ids an import reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { requirements, fromObjectives, type L3Guide } from "../src/lib/frameworks-core.ts";
import { objectiveOf, parseResults } from "../src/lib/fw-import-core.ts";
import type { Bundle } from "../src/lib/frameworks-build-core.ts";

const dir = path.join(import.meta.dirname, "..", "data", "frameworks");
const B: Bundle = JSON.parse(fs.readFileSync(path.join(dir, "frameworks.json"), "utf8"));
const G: L3Guide = JSON.parse(fs.readFileSync(path.join(dir, "cmmc-l3-guide.json"), "utf8"));

test("the guide covers each of the 24 Level 3 requirements, from a recorded edition", () => {
  assert.equal(G.source.version, "2.13");
  assert.match(G.source.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(G.reqs), B.cmmc.l3.map((r) => r.id));
  const rq = requirements(B, "l3", { l3Guide: G });
  assert.equal(rq.length, 24);
  for (const r of rq) {
    assert.ok(r.title, `${r.id} named`);
    assert.ok(r.objectives.length >= 2 && r.examine && r.interview && r.test && r.discussion && r.further, `${r.id} complete`);
    const num = r.id.replace(/^[A-Z]{2}\.L3-/, "");
    for (const o of r.objectives) {
      assert.match(o.id, new RegExp(`^${num.replace(/\./g, "\\.")}\\[(odp\\d+|[a-z])\\]$`), o.id);
      assert.ok(o.text.length > 10 && !/[;]$|\band$/.test(o.text), `${o.id} text: ${o.text}`);
      assert.equal(objectiveOf(o.id, r), o.id);
      assert.equal(objectiveOf(o.id.replace(/^.*\[/, "["), r), o.id, "the letter alone beside the requirement");
    }
    assert.equal(new Set(r.objectives.map((o) => o.id)).size, r.objectives.length);
  }
  assert.equal(rq.reduce((k, r) => k + r.objectives.length, 0), 89);
  const r = rq.find((x) => x.id === "AC.L3-3.1.3e")!;
  assert.deepEqual(r.objectives.map((o) => o.id), ["3.1.3e[odp1]", "3.1.3e[a]", "3.1.3e[b]"]);
  assert.equal(r.title, "Secured Information Transfer");
  assert.ok(!/CMMC Assessment Guide/.test(JSON.stringify(G.reqs)), "no page headers or footers left in the text");
});

test("Level 3 objectives decide the requirement and import like Level 2's; without the guide, requirements stand alone", () => {
  const rq = requirements(B, "l3", { l3Guide: G }), r = rq.find((x) => x.id === "AC.L3-3.1.2e")!;
  assert.equal(fromObjectives(r.objectives.map((o) => o.id), { "3.1.2e[a]": "MET", "3.1.2e[b]": "NOT MET" }), "NOT MET");
  const p = parseResults([["Requirement", "Objective", "Result"], ["AC.L3-3.1.2e", "[a]", "MET"], ["AC.L3-3.1.2e", "3.1.2e[b]", "MET"], ["AC.L3-3.1.3e", "ODP1", "MET"]], rq);
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.objectives.map((o) => o.obj), ["3.1.2e[a]", "3.1.2e[b]", "3.1.3e[odp1]"]);
  assert.ok(requirements(B, "l3").every((x) => !x.objectives.length && x.points === 1));
});
