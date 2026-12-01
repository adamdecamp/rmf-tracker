// Tenable OT Security GraphQL responses, sanitized and hand-written in the shape of the recorded responses in Tenable's
// pyTenable tests (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromTenableOt, totPage } from "../src/lib/integ-tenableot-core.ts";

const asset = { id: "aaaaaaaa-0000-0000-0000-000000000001", name: "TEST PLC 1", type: "PlcType", category: "ControllersCategory", criticality: "HighCriticality", vendor: "TEST Vendor", model: "M1", firmwareVersion: "2.1",
  os: null, purdueLevel: "Level1", firstSeen: "2026-01-01T00:00:00.000Z", lastSeen: "2026-11-29T00:00:00.000Z", ips: { nodes: ["10.20.0.5", "fe80::1"] }, macs: { nodes: ["00:11:22:AA:BB:CC"] },
  plugins: { nodes: [{ id: 500001, name: "TEST PLC denial of service", source: "OT", family: "SCADA", severity: "High" }, { id: 10107, name: "TEST info", source: "Nessus", family: "Web Servers", severity: "Info" }] } };

test("Tenable OT: assets by UUID with IP and MAC; non-Info plugins as vulnerabilities with CVEs, CVSS and solution; re-check only when complete", () => {
  const a = totPage({ data: { assets: { pageInfo: { endCursor: "Y3Vyc29y" }, count: 1, nodes: [asset, { name: "no id" }] } } }, "assets");
  const p = totPage({ data: { plugins: { pageInfo: { endCursor: null }, nodes: [{ id: 500001, name: "TEST", severity: "High", details: { description: "TEST description.", solution: "TEST upgrade.", cvssBaseScore: "5.0", cvssV3BaseScore: "7.5", refs: [{ name: "CVE", value: "CVE-2026-1111", url: "x" }, { name: "CWE", value: "20" }] } }] } } }, "plugins");
  assert.equal(a.endCursor, "Y3Vyc29y"); assert.equal(a.count, 1);
  const b = fromTenableOt(a.nodes, p.nodes, "tot", { complete: true });
  assert.deepEqual(b.assets[0], { ref: "tot:aaaaaaaa-0000-0000-0000-000000000001", kind: "host", hostname: null, fqdn: null, netbios: null, ip: "10.20.0.5", mac: "00:11:22:aa:bb:cc", cloudId: null, agentId: "aaaaaaaa-0000-0000-0000-000000000001", appId: null, os: null });
  assert.equal(b.obs.length, 1);
  const o = b.obs[0];
  assert.equal(o.sourceId, "aaaaaaaa-0000-0000-0000-000000000001|500001"); assert.equal(o.severity, "high"); assert.equal(o.cvss, 7.5); assert.equal(o.cvssVersion, "3");
  assert.deepEqual(o.cves, ["CVE-2026-1111"]); assert.equal(o.remediation, "TEST upgrade."); assert.match(o.description, /Asset: TEST PLC 1, TEST Vendor M1, firmware 2\.1, Purdue Level1\./);
  assert.deepEqual(b.coverage, [{ assetRefs: ["tot:aaaaaaaa-0000-0000-0000-000000000001"], scope: "vuln" }]);
  assert.ok(b.warnings.some((w) => /1 asset\(s\) without an id/.test(w)) && b.warnings.some((w) => /1 informational plugin/.test(w)));
  assert.deepEqual(fromTenableOt(a.nodes, [], "tot", { complete: false }).coverage, []);
  assert.throws(() => totPage({ errors: [{ message: "TEST unauthorized" }] }, "assets"), /Tenable OT: TEST unauthorized/);
  assert.throws(() => totPage({ data: {} }, "assets"), /Expecting a Tenable OT GraphQL assets response/);
});

test("Tenable OT events: policy hits as alerts on the destination asset, open until resolved, Tenable OT's severity", async () => {
  const { fromTenableOtEvents, totEventsPage } = await import("../src/lib/integ-tenableot-core.ts");
  // Shaped like the recorded event in pyTenable's tests/ot/test_events.py.
  const p = totEventsPage({ data: { events: { pageInfo: { endCursor: "C1" }, nodes: [
    { id: "a54444f5-318f-4e2f-92a9-623b69f1c837", eventType: { type: "Conversation", group: "NetworkEvent", description: "Unauthorized Conversation", category: "NetworkEvents" }, srcIP: "192.0.2.5", dstIP: "192.0.2.6", time: "2026-11-30T07:53:51.349315Z", severity: "Medium", category: "NetworkEvents", resolved: false, resolvedTs: null, protocolNiceName: "S7", policy: { id: "p1", title: "Use of Unauthorized Protocols in Siemens SIMATIC Controllers", level: "Medium" }, srcAssets: { nodes: [{ id: "s1", name: "eng-ws" }] }, dstAssets: { nodes: [{ id: "d1", name: "plc-1" }] }, logId: 288, type: "Conversation" },
    { id: "e2", eventType: { description: "Firmware change" }, time: "2026-11-30T08:00:00Z", severity: "High", resolved: true, resolvedTs: "2026-11-30T09:00:00Z", resolvedUser: "admin", policy: { title: "Firmware Version Change" }, srcAssets: { nodes: [{ id: "s2", name: "plc-2" }] }, dstAssets: { nodes: [] } },
    { id: "e3", time: "2026-11-30T08:01:00Z", severity: "Weird", resolved: false, srcAssets: { nodes: [] }, dstAssets: { nodes: [] } },
  ] } } });
  assert.equal(p.endCursor, "C1");
  const b = fromTenableOtEvents(p.nodes, "tot");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity, o.assetRef]), [["event:a54444f5-318f-4e2f-92a9-623b69f1c837", "alert", true, "medium", "tot:d1"], ["event:e2", "alert", false, "high", "tot:s2"], ["event:e3", "alert", true, null, null]]);
  assert.equal(b.obs[0].title, "Tenable OT event: Use of Unauthorized Protocols in Siemens SIMATIC Controllers");
  assert.match(b.obs[0].description, /From eng-ws to plc-1 over S7\./); assert.match(b.obs[1].description, /Resolved by admin\./);
  assert.ok(b.warnings.some((w) => /Weird/.test(w)));
  assert.throws(() => totEventsPage({ errors: [{ message: "Unknown field" }] }), /Tenable OT: Unknown field/);
});
