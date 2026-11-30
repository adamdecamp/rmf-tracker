import { test } from "node:test";
import assert from "node:assert/strict";
import { fromFalconAlerts, falconAlerts, FALCON_CLOUDS, splunkSearchProblem, dedupeCsvHeader, splunkTime } from "../src/lib/integ-edr-core.ts";

// Sanitized, hand-written alerts with the fields CrowdStrike's SDK sample reads.
const alerts = { meta: {}, resources: [
  { composite_id: "aaa:ind:bbb:ccc-1", name: "TEST credential theft", description: "TEST", severity_name: "High", status: "new", created_timestamp: "2026-11-30T01:00:00.000Z", updated_timestamp: "2026-11-30T02:00:00.000Z",
    product: "epp", tactic: "Credential Access", technique: "OS Credential Dumping", assigned_to_name: "TEST Analyst", device: { device_id: "dev-1", hostname: "WS01", local_ip: "10.60.0.1" } },
  { composite_id: "aaa:ind:bbb:ccc-2", name: "TEST closed", severity_name: "Informational", status: "closed", created_timestamp: "2026-11-29T01:00:00Z", updated_timestamp: "2026-11-29T02:00:00Z" },
  { composite_id: "x" },
] };

test("Falcon alerts: severity names, status, device when present, the rest kept raw", () => {
  const b = fromFalconAlerts(falconAlerts(alerts), "falcon");
  assert.equal(b.obs.length, 2);
  const [a, c] = b.obs;
  assert.equal(a.severity, "high"); assert.equal(a.open, true); assert.equal(a.assetRef, "dev-1"); assert.equal(b.assets[0].hostname, "ws01"); assert.equal(b.assets[0].ip, "10.60.0.1");
  assert.deepEqual(a.raw, { product: "epp", tactic: "Credential Access", technique: "OS Credential Dumping", assigned_to: "TEST Analyst" });
  assert.equal(c.severity, "info"); assert.equal(c.open, false); assert.equal(c.assetRef, null);
  assert.ok(b.warnings.some((w) => /1 alert\(s\) without an id or name/.test(w)));
  assert.throws(() => falconAlerts({ errors: [] }), /No alerts/);
  assert.equal(FALCON_CLOUDS["us-gov-1"], "https://api.laggar.gcw.crowdstrike.com");
});

test("Splunk searches: must start properly, and commands that write or send data are refused", () => {
  assert.equal(splunkSearchProblem("search index=notable | table _time rule_name urgency"), null);
  assert.equal(splunkSearchProblem("| makeresults count=1"), null);
  assert.match(splunkSearchProblem("index=notable")!, /Start the search/);
  assert.match(splunkSearchProblem("search index=notable | collect index=summary")!, /can't use collect/);
  assert.match(splunkSearchProblem("search index=x | outputlookup bad.csv | sendemail to=x@example.test")!, /outputlookup, sendemail/);
  assert.match(splunkSearchProblem("| delete")!, /delete/);
  assert.equal(splunkSearchProblem("search sendemail_logs=1"), null, "a field named like a command is not the command");
  assert.match(splunkSearchProblem("")!, /Enter the search/);
});

test("Splunk export CSV: a repeated header is dropped; times are UTC seconds with fractions", () => {
  assert.equal(dedupeCsvHeader("a,b\n1,2\na,b\n3,4\n"), "a,b\n1,2\n3,4\n");
  assert.equal(splunkTime(1764460800123), "1764460800.123");
});
