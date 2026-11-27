import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { rollup, readiness, ztFromControl, ztRollup, type ZtStatus } from "../src/lib/zt-core.ts";
import { parseControlId, bareId, withRev } from "../src/lib/rev.ts";

test("roll-up rules match the ZT Control Compliance Mapper", () => {
  const s = (x: string) => x.split("") as ZtStatus[];
  assert.equal(rollup(s("CCC"), "standard", 80), "C");
  assert.equal(rollup(s("CCN"), "standard", 80), "P");
  assert.equal(rollup(s("NNN"), "standard", 80), "N");
  assert.equal(rollup(s("XXM"), "standard", 80), "X", "nothing assessed");
  assert.equal(rollup(s("CCCCN"), "strict", 80), "N");
  assert.equal(rollup(s("CCCCN"), "threshold", 80), "C", "80% meets threshold");
  assert.equal(rollup(s("CCCNN"), "threshold", 80), "P");
  assert.equal(readiness(s("CPNAZ")), 50, "(1 + 0.5 + 0) / 3 applicable");
});

test("assessment result overrides implementation status; inheritance wins", () => {
  assert.equal(ztFromControl({ included: 1, impl_status: "Implemented", assess_status: "Other Than Satisfied" }), "N");
  assert.equal(ztFromControl({ included: 1, impl_status: "Planned", assess_status: "Not Assessed" }), "P");
  assert.equal(ztFromControl({ included: 0, impl_status: "Implemented", assess_status: "Satisfied" }), "A", "tailored out");
  assert.equal(ztFromControl({ included: 1, impl_status: "Planned", assess_status: "Not Assessed", inherited_status: "Implemented", inherited_assess: "Satisfied" }), "C");
});

test("bundled dataset rolls up end to end and finds blocked Advanced activities", () => {
  const d = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "data", "zt", "zt-overlays.json"), "utf8"));
  assert.equal(d.acts.length, 152);
  const target = new Set(d.acts.filter((a: { level: string }) => a.level === "Target").flatMap((a: { controls: string[] }) => a.controls));
  const all = ztRollup(d, (id) => (target.has(id) ? "C" : "M"), "standard", 80);
  assert.equal(all.levels.Target.t.C, d.acts.filter((a: { level: string; controls: string[] }) => a.level === "Target" && a.controls.length).length, "every mapped Target activity compliant");
  const none = ztRollup(d, () => "N", "standard", 80);
  assert.ok(none.blocked.length > 0, "Advanced activities with Target predecessors are blocked");
});

test("revision-aware control IDs", () => {
  assert.equal(parseControlId("AC-2 (7)", "rev5"), "ac-2.7");
  assert.equal(parseControlId("ac-02(07)", "rev4"), "r4_ac-2.7");
  assert.equal(parseControlId("SC–7", "rev5"), "sc-7");
  assert.equal(bareId("r4_ia-2.1"), "ia-2.1");
  assert.equal(withRev("rev4", "r4_ia-2"), "r4_ia-2");
});
