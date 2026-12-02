// SP 800-60 information types synced into the database over RAMP's earlier hand-entered rows: official types added,
// mismatched rows retired but kept for the systems that chose them, custom rows untouched, and the sync runs once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, all, run, setSetting } from "../../src/lib/db.ts";
import { syncInfoTypes } from "../../src/lib/info-types.ts";
import { system } from "./fixtures.ts";

test("information types: sync adds SP 800-60's types, retires mismatched built-in rows, keeps systems' choices", () => {
  const ins = (code: string, name: string, c: string, i: string, a: string, custom = 0) =>
    Number(run("INSERT INTO info_types(code, name, category, conf, integ, avail, custom) VALUES (?,?,?,?,?,?,?)", code, name, "old", c, i, a, custom).lastInsertRowid);
  const wrong = ins("C.2.8.1", "Administrative Management", "Low", "Low", "Low");   // C.2.8.1 is Central Fiscal Operations
  const same = ins("C.3.5.7", "Information Management", "Low", "Low", "Low");       // SP 800-60: Low/Moderate/Low
  const custom = ins("ORG.9", "Mission planning data", "High", "High", "High", 1);
  const sid = system("TEST info types");
  run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail) VALUES (?,?,?,?,?)", sid, wrong, "Moderate", "Low", "Low");
  setSetting("info_types_source", "");

  syncInfoTypes();
  const row = (id: number) => get<{ code: string; name: string; category: string; conf: string; integ: string; avail: string; retired: number; source: string | null }>("SELECT * FROM info_types WHERE id = ?", id)!;
  assert.equal(row(wrong).retired, 1);
  assert.deepEqual([row(same).category, row(same).conf, row(same).integ, row(same).avail, row(same).retired, row(same).source], ["Information and Technology Management", "Low", "Moderate", "Low", 0, "SP 800-60 Vol. 2 Rev. 1"]);
  assert.equal(row(custom).retired, 0); assert.equal(row(custom).conf, "High");
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM info_types WHERE source = 'SP 800-60 Vol. 2 Rev. 1' AND retired = 0")!.n, 165);
  assert.ok(get("SELECT 1 x FROM info_types WHERE code = 'C.2.8.1' AND name = 'Central Fiscal Operations' AND retired = 0"));
  // The system keeps the type it chose, with its own levels.
  assert.deepEqual(all<{ info_type_id: number; conf: string }>("SELECT info_type_id, conf FROM system_info_types WHERE system_id = ?", sid).map((r) => [r.info_type_id, r.conf]), [[wrong, "Moderate"]]);

  // Once per data version: a second run changes nothing.
  const before = get<{ n: number }>("SELECT COUNT(*) n FROM info_types")!.n;
  assert.equal(syncInfoTypes(), undefined);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM info_types")!.n, before);
});
