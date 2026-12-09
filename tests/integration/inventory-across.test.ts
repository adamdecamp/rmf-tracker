// Inventory across systems: the systems the user can see, each with its inventory summed as its Inventory tab sums it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("inventory across systems: visibility, disposed systems, superseded hosts, integration hosts, and the same summary as each system's tab", async () => {
  const { inventoryAcross, inventoryPicture, inventorySummaries } = await import("../../src/lib/inventory.ts");
  const eol = system("TEST invx eol"), seol = system("TEST invx seol"), rogue = system("TEST invx rogue"), clean = system("TEST invx clean"), none = system("TEST invx none"), hidden = system("TEST invx hidden"), gone = system("TEST invx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const comp = (sid: number, name: string, o: { kind?: string; eol?: string; ip?: string } = {}) =>
    run("INSERT INTO components(system_id, name, kind, eol_date, ip_or_fqdn) VALUES (?,?,?,?,?)", sid, name, o.kind ?? "Hardware", o.eol ?? null, o.ip ?? "");
  let n = 0;
  const host = (sid: number, key: string, plugins: string[] = [], superseded = 0) => {
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', ?, 1)", sid, `sha-invx-${++n}`).lastInsertRowid);
    const h = Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, fqdn, ip, scan_end, superseded) VALUES (?,?,?,?,?,?,datetime('now'),?)", imp, sid, key, key, `${key}.example.test`, `10.1.${n}.1`, superseded).lastInsertRowid);
    plugins.forEach((p, i) => run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?,?,?,4,'high',datetime('now'))", h, 900 + i, p));
  };
  comp(eol, "e1", { eol: "2019-01-01" }); comp(eol, "e2", { eol: "2020-01-01" }); comp(eol, "App", { kind: "Software" });
  host(eol, "e1");
  comp(seol, "s1", { eol: "2035-01-01" });
  host(seol, "s1", ["Microsoft Windows Server 2012 Unsupported Version Detection", "Apache Log4j 1.x Multiple Vulnerabilities"]);
  host(seol, "s1", ["Unsupported Unix Operating System"], 1);
  comp(rogue, "r1", { eol: "2035-01-01" });
  host(rogue, "r1"); host(rogue, "stray");
  run("INSERT INTO integ_assets(system_id, kind, name, hostname, fqdn, ip, first_seen, last_seen) VALUES (?, 'host', 'tool-only', 'tool-only', 'tool-only.example.test', '10.9.9.9', datetime('now'), datetime('now'))", rogue);
  run("INSERT INTO integ_assets(system_id, kind, name, hostname, fqdn, ip, first_seen, last_seen) VALUES (?, 'host', 'r1', 'r1', 'r1.example.test', '10.9.9.8', datetime('now'), datetime('now'))", rogue);
  comp(clean, "c1", { eol: "2035-01-01" }); host(clean, "c1");
  comp(gone, "g1", { eol: "2019-01-01" });

  const viewer = user({ name: "invx-view" }), admin = user({ name: "invx-admin", admin: true });
  for (const s of [eol, seol, rogue, clean, none]) role(viewer, s, "ISSO");
  const mine = inventoryAcross(viewer).filter((x) => x.s.name.startsWith("TEST invx"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST invx eol", "TEST invx seol", "TEST invx rogue", "TEST invx clean", "TEST invx none"], "past end of support, unsupported software, unmanaged hosts, the rest, no inventory; hidden and disposed left out");
  for (const { s, sum } of mine) assert.deepEqual(sum, inventoryPicture(s.id).summary, s.name);
  assert.deepEqual([mine[0].sum.unsupported, mine[0].sum.hw, mine[0].sum.sw, mine[0].sum.unknown], [2, 2, 1, 1]);
  assert.deepEqual([mine[1].sum.seolHosts, mine[1].sum.scanned], [1, 1], "the superseded host and the Log4j plugin don't count");
  assert.deepEqual([mine[2].sum.unmanaged, mine[2].sum.scanned], [2, 3], "the stray scanned host and the tool-only host; r1 seen by both is one host");

  const every = inventoryAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
  const of = inventorySummaries();
  for (const id of [...every, gone]) assert.deepEqual(of(id), inventoryPicture(id).summary, `inventorySummaries for system ${id}, disposed ones too (the portfolio report shows them)`);
  const { unmanagedCounts } = await import("../../src/lib/inventory.ts");
  const un = unmanagedCounts();
  for (const id of [...every, gone]) assert.equal(un(id), inventoryPicture(id).unmanaged.length, `unmanagedCounts for system ${id}`);
  assert.equal(un(rogue), 2);
});
