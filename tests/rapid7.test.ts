import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRapid7, r7Page } from "../src/lib/integ-rapid7-core.ts";

const asset = { id: 12, hostName: "app01.example.test", ip: "10.2.3.4", mac: "00:1A:2B:3C:4D:5E", os: "Ubuntu Linux 22.04", vulnerabilities: { total: 2 } };
const defs = new Map<string, Record<string, any>>([["ssh-weak-ciphers", { title: "TEST Weak SSH ciphers", severity: "Severe", cvss: { v3: { score: 5.3 } }, cves: ["CVE-2008-5161"], exploits: 0, description: { text: "TEST desc" } }],
  ["apache-old", { title: "TEST Apache", severity: "Critical", cvss: { v2: { score: 10 } }, exploits: 2 }]]);

test("Rapid7: one record per finding result; statuses per Rapid7; severity from CVSS; complete assets re-checked", () => {
  const b = fromRapid7([
    { asset, complete: true, findings: [{ id: "ssh-weak-ciphers", status: "vulnerable", since: "2026-11-01T00:00:00Z", results: [{ port: 22, protocol: "tcp", proof: "<p>TEST cipher</p>", status: "vulnerable" }, { port: 2222, protocol: "tcp", status: "vulnerable-with-exception-applied" }] },
      { id: "apache-old", status: "invulnerable", results: [{ port: 80, protocol: "tcp", status: "not-vulnerable" }] }, { id: "unknown-vuln", status: "vulnerable", results: [] }] },
    { asset: { id: 13, hostName: "db01" }, findings: [], complete: false }], defs, "TEST");
  assert.deepEqual([b.assets[0].hostname, b.assets[0].fqdn, b.assets[0].ip, b.assets[0].mac, b.assets[0].os], ["app01", "app01.example.test", "10.2.3.4", "00:1a:2b:3c:4d:5e", "Ubuntu Linux 22.04"]);
  assert.deepEqual(b.obs.map((o) => [o.pluginId, o.port, o.open, o.severity]), [["ssh-weak-ciphers", 22, true, "medium"], ["ssh-weak-ciphers", 2222, true, "medium"], ["apache-old", 80, false, "critical"], ["unknown-vuln", null, true, null]]);
  assert.equal(b.obs[1].statusOrig, "vulnerable, vulnerable-with-exception-applied"); assert.match(b.obs[0].description, /Proof: TEST cipher/);
  assert.deepEqual([b.obs[0].cves, b.obs[2].exploit, b.obs[3].title], [["CVE-2008-5161"], true, "unknown-vuln"]);
  assert.deepEqual(b.coverage, [{ assetRefs: ["r7:12"], scope: "vuln" }], "only completely read assets count as re-checked");
  assert.ok(b.warnings.some((w) => /without the vulnerability's details/.test(w)));
  assert.deepEqual(r7Page({ resources: [{ id: 1 }], page: { totalPages: 3 } }), { resources: [{ id: 1 }], totalPages: 3 });
  assert.throws(() => r7Page({}), /Rapid7 API v3 page/);
});
