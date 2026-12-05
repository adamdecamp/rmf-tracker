// Applying CMS ARS 5.2 to a system: the Moderate baseline, then the HVA overlay on top, with no drift afterwards.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { all, get, run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

const d = JSON.parse(fs.readFileSync("data/cms/cms-ars-5.2.json", "utf8")) as { baselines: Record<string, string[]>; hva: string[] };

test("CMS ARS Moderate, then the HVA overlay: CMS's controls added, baseline check clean", async () => {
  const { applyBaseline, applyOverlay, baselineCheck, OVERLAYS } = await import("../../src/lib/systems.ts");
  for (const c of new Set([...d.baselines.high, ...d.hva]))
    run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  const sid = system("TEST cms moderate");
  const r = applyBaseline(sid, "cms-moderate");
  assert.equal(r.added + r.skipped, 443);
  assert.equal(get<{ baseline: string }>("SELECT baseline FROM systems WHERE id = ?", sid)!.baseline, "cms-moderate");
  assert.deepEqual(baselineCheck(sid)!.missing, []);
  assert.ok(OVERLAYS.some((o) => o.id === "cms-hva"));
  const before = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", sid).map((x) => x.control_id));
  const o = applyOverlay(sid, "cms-hva");
  assert.equal(o.added, d.hva.filter((id) => !before.has(id)).length, "only HVA controls the baseline didn't already add");
  const hvaRows = all<{ control_id: string; origin: string }>("SELECT control_id, origin FROM system_controls WHERE system_id = ? AND origin = 'overlay:cms-hva'", sid);
  assert.ok(hvaRows.length > 0 && hvaRows.every((x) => d.hva.includes(x.control_id)));
  assert.deepEqual(baselineCheck(sid)!.missing, []);
});
