// Nozomi Networks OpenAPI query results, sanitized and hand-written with the field names in Nozomi's data model
// reference for nodes and node_cves (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromNozomi, nozomiRows, NOZOMI_NODES, NOZOMI_CVES } from "../src/lib/integ-nozomi-core.ts";

const nodes = { header: ["id", "label", "ip"], total: 4, result: [
  { id: "n1", label: "plc-01", ip: "192.0.2.21", mac_address: "00:11:22:33:44:55", vendor: "Example", product_name: "PLC 9000", firmware_version: "2.1", zone: "Cell1", level: "1", type: "controller", is_broadcast: false, is_public: false, last_activity_time: 1796000000000 },
  { id: "n2", label: "192.0.2.22", ip: "192.0.2.22", os: "Windows 10", is_broadcast: false, is_public: false },
  { id: "n3", label: "broadcast", ip: "192.0.2.255", is_broadcast: true },
  { id: "n4", label: "8.8.8.8", ip: "8.8.8.8", is_public: true },
] };
const cves = { header: [], total: 4, result: [
  { id: "c1", node_id: "n1", cve: "CVE-2024-0001", cve_score: 9.8, cve_summary: "Example.", cwe_id: "787", time: 1795000000000, likelihood: 1.0, resolved: false },
  { id: "c2", node_id: "n2", cve: "CVE-2024-0002", cve_score: 5.0, likelihood: 0.3, resolved: false, latest_hotfix: "KB5000002", minimum_hotfix: "KB5000001" },
  { id: "c3", node_id: "n2", cve: "CVE-2024-0003", cve_score: 7.5, likelihood: 1, resolved: true, resolution_reason: "hotfix installed" },
  { id: "c4", node_id: "zz", cve: "CVE-2024-0004", cve_score: 7.5 },
] };

test("Nozomi: local nodes as assets, CVEs with CVSS, low likelihood for review, resolved not open, coverage only when complete", () => {
  const b = fromNozomi(nozomiRows(nodes), nozomiRows(cves), "nz", { complete: true });
  assert.deepEqual(b.assets.map((a) => [a.ref, a.hostname, a.ip, a.mac, a.os]), [["nozomi:n1", "plc-01", "192.0.2.21", "00:11:22:33:44:55", "firmware 2.1"], ["nozomi:n2", null, "192.0.2.22", null, "Windows 10"]]);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.reviewNeeded, o.severity, o.cvss]), [["n1|CVE-2024-0001", true, false, "critical", 9.8], ["n2|CVE-2024-0002", true, true, "medium", 5], ["n2|CVE-2024-0003", false, false, "high", 7.5]]);
  assert.deepEqual(b.obs[0].cwes, ["CWE-787"]); assert.equal(b.obs[1].remediation, "Install KB5000002 (at least KB5000001).");
  assert.deepEqual(b.coverage, [{ assetRefs: ["nozomi:n1", "nozomi:n2"], scope: "vuln" }]);
  for (const re of [/2 broadcast or public/, /1 CVE\(s\) with a Nozomi likelihood under 0.5/, /1 CVE\(s\) Nozomi reports as resolved/, /1 CVE row\(s\) for nodes not in the node list/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.deepEqual(fromNozomi(nozomiRows(nodes), nozomiRows(cves), "nz", { complete: false }).coverage, []);
  assert.throws(() => nozomiRows({ error: "Unknown data source" }), /Nozomi OpenAPI: Unknown data source/);
  assert.throws(() => nozomiRows([]), /Expecting a Nozomi OpenAPI query response/);
  assert.match(NOZOMI_NODES, /^nodes \| select id .* \| head 20000$/); assert.match(NOZOMI_CVES, /^node_cves \| select id node_id cve /);
});
