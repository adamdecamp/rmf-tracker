// HCL BigFix session relevance results, sanitized and hand-written in the delimited-string rows RAMP's queries ask for
// (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromBigfix, bigfixQueries, bigfixResult, BF_SEP } from "../src/lib/integ-bigfix-core.ts";

const now = new Date("2026-11-30T12:00:00Z");
const row = (...v: string[]) => v.join(BF_SEP);

test("BigFix: computers as assets, stale clients flagged and not re-checked, relevant patch Fixlets as vulnerabilities", () => {
  const b = fromBigfix(bigfixResultsOf({
    computers: [
      row("101", "Sun, 29 Nov 2026 08:00:00 +0000", "Win11 10.0.26100", "11.0.3.82", "10.1.2.3;fe80::1", "ws01.example.test", "WS01"),
      row("102", "Sun, 01 Nov 2026 08:00:00 +0000", "RHEL 9", "11.0.3.82", "10.1.2.4", "", "SRV02"),
      row("103", "", "", "", "", "", "NEW03"),
      row("", "x"),
    ],
    fixlets: [
      row("Patches for Windows", "5001", "Critical", "CVE-2026-0001, CVE-2026-0002", "Tue, 10 Nov 2026", "MS26-001: TEST cumulative update"),
      row("Patches for Windows", "5002", "Unspecified", "CVE-2026-0003", "", "TEST || update with separator"),
      row("Patches for RHEL 9", "7001", "Important", "CVE-2026-0004", "", "RHSA-2026:0001"),
    ],
    relevant: [row("101", "Patches for Windows/5001;;Patches for Windows/5002;;Patches for Windows/9999"), row("102", "Patches for RHEL 9/7001")],
  }), "bigfix", { days: 7, now });
  assert.equal(b.assets.length, 3);
  assert.deepEqual(b.assets[0], { ref: "bigfix:101", kind: "host", hostname: "ws01", fqdn: "ws01.example.test", netbios: null, ip: "10.1.2.3", mac: null, cloudId: null, agentId: "101", appId: null, os: "Win11 10.0.26100" });
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity]), [
    ["bigfix:101|last-report", "configuration", false, "info"],
    ["bigfix:101|Patches for Windows/5001", "vulnerability", true, "critical"],
    ["bigfix:101|Patches for Windows/5002", "vulnerability", true, null],
    ["bigfix:102|last-report", "configuration", true, "medium"],
    ["bigfix:103|last-report", "configuration", true, "medium"]]);
  assert.deepEqual(b.obs[1].cves, ["CVE-2026-0001", "CVE-2026-0002"]); assert.equal(b.obs[1].title, "MS26-001: TEST cumulative update");
  assert.equal(b.obs[2].title, "TEST || update with separator", "the name is the last field, so a separator in it survives");
  assert.deepEqual(b.coverage, [{ assetRefs: ["bigfix:101"], scope: "vuln" }], "only computers that reported recently are re-checked");
  for (const re of [/1 computer row\(s\) without an id/, /2 computer\(s\) haven't reported in 7 days/, /1 relevant Fixlet\(s\) with a source severity RAMP doesn't map/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  const q = bigfixQueries("cve");
  assert.match(q.fixlets, /exists cve id lists whose \(it != ""\) of it/); assert.doesNotMatch(bigfixQueries("all").fixlets, /cve id lists whose/);
  for (const v of Object.values(q)) assert.ok(!v.includes("+"), "HCL documents that + isn't read correctly in REST API queries");
  assert.throws(() => bigfixResult({ value: [] }), /Expecting a BigFix REST API query response/);
});

function bigfixResultsOf(d: { computers: string[]; fixlets: string[]; relevant: string[] }) {
  return { computers: bigfixResult({ result: d.computers, plural: true, type: "string" }), fixlets: bigfixResult({ result: d.fixlets }), relevant: bigfixResult({ result: d.relevant }) };
}
