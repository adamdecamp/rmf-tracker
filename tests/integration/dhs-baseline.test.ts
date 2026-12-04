// Applying a DHS 4300A baseline (Attachment CC) to a system: DHS's own control list, no drift afterwards, Rev. 5 only.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { all, get, run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

const cc = JSON.parse(fs.readFileSync("data/dhs/dhs-4300a-attachment-cc.json", "utf8")) as { baselines: Record<string, string[]> };

test("DHS 4300A Moderate: applies DHS's 316 controls, checks clean, and High drops AC-2(5)", async () => {
  const { applyBaseline, baselineCheck } = await import("../../src/lib/systems.ts");
  for (const c of new Set([...cc.baselines.moderate, ...cc.baselines.high, "ac-2.5"]))
    run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  const sid = system("TEST dhs moderate");
  const r = applyBaseline(sid, "dhs-moderate");
  assert.equal(r.added + r.skipped, 316);
  assert.equal(get<{ baseline: string }>("SELECT baseline FROM systems WHERE id = ?", sid)!.baseline, "dhs-moderate");
  const got = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", sid).map((x) => x.control_id));
  assert.ok(got.has("ac-2.3") && got.has("ac-2.5") && got.has("sc-7.18"), "DHS Moderate keeps AC-2(5) and SC-7(18)");
  assert.deepEqual(baselineCheck(sid)!.missing, []);
  const hi = system("TEST dhs high");
  applyBaseline(hi, "dhs-high");
  const hiGot = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", hi).map((x) => x.control_id));
  assert.ok(!hiGot.has("ac-2.5"), "DHS took AC-2(5) out of its High baseline");
  assert.deepEqual(baselineCheck(hi)!.missing, []);
});
