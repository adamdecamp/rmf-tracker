// Connectors stop taking new data once their system is decommissioned: file imports, API/internal/folder/spool syncs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { connector as load } from "../../src/lib/integ.ts";
import { importFiles, syncApi, syncInternal, syncSpool, syncWatched, assertSystemLive } from "../../src/lib/integ-connectors.ts";
import { system, connector, user } from "./fixtures.ts";

test("decommissioned system: connector imports and syncs are refused", async () => {
  const admin = user({ admin: true, name: "TEST decom admin" });
  const live = system("TEST decom live"), gone = system("TEST decom gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const c = load(connector({ impl: "tenable_sc", product: "tenable_sc", name: "TEST decom conn", system_id: gone }))!;
  const msg = /decommissioned/;
  assert.throws(() => importFiles(admin, c, [{ name: "a.csv", data: Buffer.from("x") }], { preview: true, force: false }), msg);
  assert.throws(() => importFiles(admin, c, [{ name: "a.csv", data: Buffer.from("x") }], { preview: false, force: true }), msg);
  await assert.rejects(syncApi(admin, c, { preview: true }), msg);
  assert.throws(() => syncInternal(admin, c), msg);
  assert.throws(() => syncSpool(admin, c), msg);
  assert.throws(() => syncWatched(admin, c), msg);
  assert.equal(load(c.id)!.last_attempt_at, null, "a refused sync leaves no attempt behind");
  // A live system and an org-wide connector pass the check.
  assert.doesNotThrow(() => assertSystemLive({ system_id: live }));
  assert.doesNotThrow(() => assertSystemLive({ system_id: null }));
});
