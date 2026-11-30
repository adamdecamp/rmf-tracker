// Snort 3 alert_json and CISA ScubaGear results, from sanitized hand-written files shaped per Snort's documented
// field names and CISA's published ScubaGear sample (not from either tool's own output).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSnortJson, fromScubaResults, snortTime, jsonObjects } from "../src/lib/integ-formats-core.ts";
import { detectFormat } from "../src/lib/format-detect-core.ts";

const now = new Date("2026-11-30T12:00:00Z");

test("Snort alert_json: documented fields, grouped per rule, source and destination; priority to severity; year assumed", () => {
  const ev = (o: Record<string, unknown>) => JSON.stringify({ timestamp: "11/29-09:23:39.153899", pkt_num: 5, proto: "TCP", pkt_gen: "stream_tcp", pkt_len: 97, dir: "C2S", src_ap: "203.0.113.7:50284", dst_ap: "10.1.2.3:80", rule: "1:1000000:1", action: "would_drop", ...o });
  const text = [ev({ msg: "TEST web attack", class: "Attempted User Privilege Gain", priority: 1 }), ev({ msg: "TEST web attack", class: "Attempted User Privilege Gain", priority: 1, timestamp: "11/29-10:00:00.000001" }),
    ev({ rule: "1:2000000:3", src_ap: "10.1.2.9:4444", dst_ap: "198.51.100.2:443", priority: 3 })].join("\n");
  const b = fromSnortJson(text, "alert_json.txt", now);
  assert.equal(b.obs.length, 2);
  const a = b.obs.find((o) => o.title === "TEST web attack")!;
  assert.equal(a.assetRef, "10.1.2.3", "the internal end is the asset");
  assert.equal(a.severity, "high"); assert.equal(a.severityOrig, "priority 1"); assert.equal(a.port, 80); assert.equal(a.protocol, "tcp");
  assert.equal(a.firstSeen, "2026-11-29T09:23:39.153Z"); assert.equal(a.lastSeen, "2026-11-29T10:00:00.000Z"); assert.equal((a.raw as any).occurrences, 2);
  const other = b.obs.find((o) => o.title === "Snort rule 1:2000000:3")!;
  assert.equal(other.severity, "low"); assert.equal(other.assetRef, "10.1.2.9");
  assert.ok(b.warnings.some((w) => /no year: 2026/.test(w)));
  // Objects with no new line between them, and the default fields only (no priority).
  const run = fromSnortJson(`{"rule":"1:3:1","src_ap":"10.0.0.1:1","dst_ap":"10.0.0.2:2"}{"rule":"1:3:1","src_ap":"10.0.0.1:1","dst_ap":"10.0.0.2:2"}`, "x", now);
  assert.equal(run.obs.length, 1); assert.equal(run.obs[0].severity, null); assert.ok(run.warnings.some((w) => /no priority/.test(w)));
  assert.throws(() => fromSnortJson(`{"event_type":"alert"}`, "x", now), /not Snort alert_json/);
  assert.equal(jsonObjects(`{"a":"}{"}\n{"b":1}`).objects.length, 2, "braces inside strings don't split objects");
  assert.equal(snortTime("12/31-23:00:00", now), "2025-12-31T23:00:00.000Z", "a date after today is last year's");
  assert.equal(snortTime("2026-11-30", now), null);
  assert.equal(detectFormat("alert_json.txt", Buffer.from(ev({}))), "Snort alert_json");
});

const scuba = (controls: Record<string, unknown>[], md: Record<string, unknown> = {}) => JSON.stringify({
  MetaData: { TenantId: "00000000-0000-0000-0000-000000000001", DisplayName: "TEST Agency", DomainName: "test.example.gov", Tool: "ScubaGear", ToolVersion: "2.0.0", TimestampZulu: "2026-11-15T21:46:53.179Z", ReportUUID: "11111111-2222-3333-4444-555555555555", ...md },
  Summary: {}, Results: { AAD: [{ GroupName: "Legacy Authentication", GroupNumber: "1", GroupReferenceURL: "https://github.com/cisagov/ScubaGear/blob/main/PowerShell/ScubaGear/baselines/aad.md#1-legacy-authentication", Controls: controls }] },
});
const ctl = (id: string, result: string, crit = "Shall") => ({ "Control ID": id, Requirement: `Legacy authentication SHALL be blocked.<span class="badge">BOD 25-01</span>`, Result: result, Criticality: crit, Details: "TEST details" });

test("ScubaGear results: a configuration finding per control on the tenant; Fail and Warning open, Pass closed, N/A skipped", () => {
  const b = fromScubaResults(scuba([ctl("MS.AAD.1.1v1", "Fail"), ctl("MS.AAD.2.1v1", "Warning", "Should"), ctl("MS.AAD.3.1v1", "Pass"), ctl("MS.AAD.4.1v1", "N/A"), ctl("MS.AAD.5.1v1", "Error")]), "ScubaResults.json");
  assert.equal(b.assets[0].ref, "m365:test.example.gov"); assert.equal(b.assets[0].kind, "cloud");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity]), [["MS.AAD.1.1v1", true, "high"], ["MS.AAD.2.1v1", true, "medium"], ["MS.AAD.3.1v1", false, "info"], ["MS.AAD.5.1v1", null, "high"]]);
  assert.equal(b.obs[0].title, "MS.AAD.1.1v1: Legacy authentication SHALL be blocked. BOD 25-01", "badge markup removed");
  assert.equal(b.obs[0].type, "configuration"); assert.equal(b.obs[0].firstSeen, "2026-11-15T21:46:53.179Z");
  assert.equal(b.obs[3].reviewNeeded, true);
  assert.ok(b.warnings.some((w) => /1 control\(s\) marked N\/A/.test(w)) && b.warnings.some((w) => /gives no severity/.test(w)));
  assert.ok(fromScubaResults(scuba([ctl("X", "Fail")], { ToolVersion: "1.5.0" }), "x").warnings.some((w) => /this file is from 1\.5\.0/.test(w)));
  assert.throws(() => fromScubaResults(`{"MetaData":{}}`, "x"), /not a ScubaGear or ScubaGoggles ScubaResults file/);
  assert.equal(detectFormat("ScubaResults.json", Buffer.from(scuba([]))), "ScubaGear results 2.0.0");
});

test("ScubaGoggles results: the same layout, filed for the Google Workspace domain; its extra result values kept for review", () => {
  const goggles = JSON.stringify({ MetaData: { Tool: "ScubaGoggles", ProductSuite: "Google Workspace", DomainName: "example.test", ToolVersion: "0.5.0", TimestampZulu: "2026-11-20T10:00:00.000Z" },
    Summary: {}, Results: { gmail: [{ GroupName: "TEST DKIM", GroupNumber: "1", GroupReferenceURL: "https://github.test/gmail.md#1-dkim", Controls: [
      { "Control ID": "GWS.GMAIL.1.1v0.5", Requirement: "DKIM SHOULD be enabled", Result: "Warning", Criticality: "Should", Details: "TEST" },
      { "Control ID": "GWS.GMAIL.2.1v0.5", Requirement: "TEST", Result: "No events found", Criticality: "Shall", Details: "TEST" },
      { "Control ID": "GWS.GMAIL.3.1v0.5", Requirement: "TEST", Result: "Pass", Criticality: "Shall", Details: "TEST" }] }] } });
  const b = fromScubaResults(goggles, "ScubaResults_x.json");
  assert.equal(b.assets[0].ref, "gws:example.test");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity, o.reviewNeeded]), [["GWS.GMAIL.1.1v0.5", true, "medium", false], ["GWS.GMAIL.2.1v0.5", null, "high", true], ["GWS.GMAIL.3.1v0.5", false, "info", false]]);
  assert.ok(!b.warnings.some((w) => /ScubaGear 2\.0\.0/.test(w)), "the ScubaGear version note doesn't apply");
  assert.equal(detectFormat("ScubaResults_x.json", Buffer.from(goggles)), "ScubaGoggles results 0.5.0");
});
