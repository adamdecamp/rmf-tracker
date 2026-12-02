import { test } from "node:test";
import assert from "node:assert/strict";
import { fromTenableVulns, tenableChunk, tenableExportBodies } from "../src/lib/integ-tenablevm-core.ts";

const v = (o: Record<string, unknown>) => ({ asset: { uuid: "a-1", hostname: "web01.example.test", fqdn: ["web01.example.test"], ipv4: ["10.0.0.7"], mac_address: ["00:1A:2B:3C:4D:5E"], operating_system: ["Linux"], agent_uuid: "ag-1" },
  plugin: { id: 19506, name: "TEST OpenSSL", synopsis: "TEST synopsis", solution: "Upgrade", cve: ["CVE-2024-0001"], cvss3_base_score: 9.8, exploit_available: true, family: "General" },
  port: { port: 443, protocol: "TCP" }, severity: "critical", state: "OPEN", first_found: "2026-10-01T00:00:00Z", last_found: "2026-11-29T00:00:00Z", indexed: "2026-11-29T01:00:00Z", ...o });

test("Tenable VM vulnerabilities: assets, plugin, port, CVEs, severity and state per Tenable's export", () => {
  const b = fromTenableVulns([v({}), v({ plugin: { id: 11111, name: "TEST fixed", cvss_base_score: 5 }, severity: undefined, state: "FIXED", last_fixed: "2026-11-28T00:00:00Z", port: { port: 0, protocol: "TCP" } }), v({}), { asset: {} }], "TEST");
  assert.equal(b.assets.length, 1);
  assert.deepEqual([b.assets[0].hostname, b.assets[0].fqdn, b.assets[0].ip, b.assets[0].mac, b.assets[0].agentId], ["web01", "web01.example.test", "10.0.0.7", "00:1a:2b:3c:4d:5e", "ag-1"]);
  assert.equal(b.obs.length, 2, "the same plugin, host and port in two chunks is one record");
  assert.deepEqual([b.obs[0].severity, b.obs[0].cvss, b.obs[0].cvssVersion, b.obs[0].cves, b.obs[0].port, b.obs[0].protocol, b.obs[0].exploit, b.obs[0].open], ["critical", 9.8, "3", ["CVE-2024-0001"], 443, "tcp", true, true]);
  assert.deepEqual([b.obs[1].severity, b.obs[1].open, (b.obs[1].raw as any).last_fixed], ["medium", false, "2026-11-28T00:00:00.000Z"], "no Tenable severity: from CVSS; FIXED is closed");
  assert.ok(b.warnings.some((w) => /without an asset UUID or plugin ID/.test(w)));
  const bodies = tenableExportBodies(1700000000.9, 20);
  assert.deepEqual(bodies.map((x) => [x.kind, x.body.num_assets, x.body.filters]), [["found", 50, { state: ["OPEN", "REOPENED", "FIXED"], last_found: 1700000000 }], ["fixed", 50, { state: ["FIXED"], last_fixed: 1700000000 }]]);
  assert.throws(() => tenableChunk({}), /JSON array of vulnerabilities/);
});
