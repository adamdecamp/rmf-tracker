// Merging or separating integration assets drops an emptied duplicate finding only when nobody acted on it.
// A finding a POA&M item or incident was opened from counts as acted on, so the item keeps its source finding.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { system, user } from "./fixtures.ts";

const asset = (name: string, sid: number) => Number(run("INSERT INTO integ_assets(system_id, name, first_seen, last_seen) VALUES (?, ?, datetime('now'), datetime('now'))", sid, name).lastInsertRowid);
const finding = (assetId: number, sid: number, fkey: string) => Number(run("INSERT INTO integ_findings(type, fkey, title, asset_id, system_id, severity, first_seen) VALUES ('vulnerability', ?, 'TEST CVE-2026-1111', ?, ?, 'high', datetime('now'))", fkey, assetId, sid).lastInsertRowid);

test("merging assets keeps a duplicate finding that a POA&M item or incident came from", async () => {
  const { mergeAssets } = await import("../../src/lib/integ.ts");
  const s = system("TEST integ merge links"), admin = user({ admin: true, name: "integ-merge" });
  const keep = asset("web01", s), dup = asset("web01.example", s);
  const survivor = finding(keep, s, `vuln|${keep}|CVE-2026-1111`);
  const linked = finding(dup, s, `vuln|${dup}|CVE-2026-1111`);
  const pid = Number(run("INSERT INTO poam_items(system_id, weakness, source, severity, status) VALUES (?, 'TEST from finding', 'Integration', 'High', 'Open')", s).lastInsertRowid);
  run("UPDATE integ_findings SET poam_id = ? WHERE id = ?", pid, linked);
  const plain = finding(dup, s, `vuln|${dup}|CVE-2026-2222`), plainDup = finding(keep, s, `vuln|${keep}|CVE-2026-2222`);

  mergeAssets(admin, dup, keep);
  const f = get<{ asset_id: number; poam_id: number | null; fkey: string }>("SELECT asset_id, poam_id, fkey FROM integ_findings WHERE id = ?", linked);
  assert.ok(f, "the finding the POA&M item came from is kept");
  assert.deepEqual([f!.asset_id, f!.poam_id], [keep, pid]);
  assert.match(f!.fkey, /\|merged:/);
  assert.ok(get("SELECT 1 FROM integ_findings WHERE id = ?", survivor));
  assert.equal(get("SELECT 1 AS x FROM integ_findings WHERE id = ?", plain), undefined, "an untouched duplicate is still folded in");
  assert.ok(get("SELECT 1 FROM integ_findings WHERE id = ?", plainDup));
});
