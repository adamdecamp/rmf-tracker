// Security tool figures for one system: hardware coverage and hosts not in the inventory, read from the components and
// hosts seen alone, give what the system's whole inventory picture gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

test("integFacts: hardware coverage and unmanaged hosts match the inventory picture", async () => {
  const { integFacts } = await import("../../src/lib/metrics.ts");
  const { inventoryPicture, hardwareCoverage } = await import("../../src/lib/inventory.ts");
  const sid = system("TEST integfacts");
  for (const [name, kind] of [["web01", "Hardware"], ["db01", "Hardware"], ["old01", "Hardware"], ["App", "Software"]]) run("INSERT INTO components(system_id, name, kind) VALUES (?,?,?)", sid, name, kind);
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', 'sha-integfacts', 3)", sid).lastInsertRowid);
  for (const [key, ago] of [["web01", 2], ["old01", 60], ["stray", 1]] as const) {
    const h = Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, scan_end) VALUES (?,?,?,?,datetime('now', ?))", imp, sid, key, key, `-${ago} days`).lastInsertRowid);
    run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 1, 'Unsupported Windows OS', 4, 'high', datetime('now'))", h);
  }
  run("INSERT INTO integ_assets(system_id, kind, name, hostname, ip, first_seen, last_seen) VALUES (?, 'host', 'tool-only', 'tool-only', '10.9.9.9', datetime('now'), datetime('now'))", sid);

  const f = integFacts(sid), p = inventoryPicture(sid), cov = hardwareCoverage(p.comps, p.hosts, new Date().toISOString().slice(0, 10), 30);
  assert.equal(f.connected, true, "a tool's host ties the system to the tools");
  assert.deepEqual([f.hardware, f.vulnCovered, f.agentCovered, f.unmanaged],
    [cov.length, cov.filter((r) => r.state.vuln === "Current").length, cov.filter((r) => r.state.endpoint === "Current").length, p.unmanaged.length]);
  assert.deepEqual([f.hardware, f.vulnCovered, f.unmanaged], [3, 1, 2], "web01 scanned recently, old01 stale, db01 never; the stray and the tool-only host aren't in the inventory");
});
