// Trellix ePO core.executeQuery output, sanitized and hand-written using the column names and console labels in
// Trellix's Web API Scripting Reference Guide (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromEpoSystems, epoRows } from "../src/lib/integ-epo-core.ts";

const now = new Date("2026-11-30T12:00:00Z");

test("ePO systems: assets by agent GUID; agents not communicating flagged; unmanaged inventoried only", () => {
  const rows = epoRows(`OK:\r\n${JSON.stringify([
    { "EPOLeafNode.NodeName": "TEST-WS01", "EPOLeafNode.LastUpdate": "2026-11-29T08:00:00-05:00", "EPOLeafNode.os": "Windows 11", "EPOLeafNode.ManagedState": 1, "EPOLeafNode.AgentVersion": "5.8.0.161", "EPOLeafNode.AgentGUID": "AAAA-1111", "EPOLeafNode.Tags": "Workstation", "EPOComputerProperties.DomainName": "TESTDOM" },
    { "EPOLeafNode.NodeName": "TEST-SRV02", "EPOLeafNode.LastUpdate": "10/1/26 9:21:49 AM EDT", "EPOLeafNode.ManagedState": "managed", "EPOLeafNode.AgentGUID": "BBBB-2222" },
    { "EPOLeafNode.NodeName": "TEST-NEW03", "EPOLeafNode.LastUpdate": null, "EPOLeafNode.ManagedState": 1 },
    { "EPOLeafNode.NodeName": "TEST-ROGUE04", "EPOLeafNode.ManagedState": 0 },
    { "System Name": "TEST-LABEL05", "Last Communication": "2026-11-30T00:00:00Z" },
    { "EPOLeafNode.os": "x" },
  ])}`);
  const b = fromEpoSystems(rows, "epo.json", { days: 7, now });
  assert.equal(b.assets.length, 5);
  assert.deepEqual(b.assets[0], { ref: "epo:aaaa-1111", kind: "host", hostname: "test-ws01", fqdn: null, netbios: null, ip: null, mac: null, cloudId: null, agentId: "AAAA-1111", appId: null, os: "Windows 11" });
  assert.deepEqual(b.obs.map((o) => [o.assetRef, o.open, o.severity, o.statusOrig]), [
    ["epo:aaaa-1111", false, "info", "communicating"],
    ["epo:bbbb-2222", true, "medium", "no communication for over 7 days"],
    ["epo:test-new03", true, "medium", "never communicated"],
    ["epo:test-label05", false, "info", "communicating"]]);
  assert.equal(b.obs[1].lastSeen, "2026-10-01T13:21:49.000Z");
  assert.match(b.obs[0].description, /Agent 5\.8\.0\.161\. Tags: Workstation\./);
  for (const re of [/1 row\(s\) without a system name/, /1 unmanaged system/, /1 managed system\(s\) whose agent hasn't communicated in 7 days/, /1 managed system\(s\) with no communication recorded/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => epoRows("Error 1: Invalid command"), /ePO: Error 1: Invalid command/);
  assert.throws(() => epoRows("OK:\nSystem Name: X"), /Expecting ePO Web API JSON output/);
});
