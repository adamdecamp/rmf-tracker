// Forescout Web API responses, sanitized and hand-written in the shape of the examples in Forescout's eyeExtend Web
// API Plugin guide (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromForescout, fsJson, fsHosts, fsRules, fsPickRules } from "../src/lib/integ-forescout-core.ts";

const policies = `{ "policies": [
  { "policyId": 5423840174599379123, "name": "Asset Classification", "description": "", "rules": [{ "ruleId": 7269473298755804321, "name": "Windows", "description": "" }] },
  { "policyId": 7680533389306876001, "name": "Antivirus Compliance", "description": "", "rules": [{ "ruleId": -1585781564882007777, "name": "Antivirus Not Running", "description": "AV service stopped." }, { "ruleId": 42, "name": "Windows", "description": "" }] }
] }`;
const hosts = `{ "hosts": [
  { "hostId": 170525084, "ip": "192.0.2.156", "mac": "0050568b007f", "_links": { "self": { "href": "https://em.example.test/api/hosts/170525084" } } },
  { "hostId": 170524982, "ip": "192.0.2.54", "mac": null, "_links": { "self": { "href": "https://em.example.test/api/hosts/170524982" } } },
  { "hostId": 170524983, "ip": "undefined", "mac": "undefined" }
] }`;

test("Forescout: 64-bit IDs exact, rules picked by ID or name, matched endpoints open, coverage per rule", () => {
  const rules = fsRules(fsJson(policies));
  assert.deepEqual(rules.map((r) => r.ruleId), ["7269473298755804321", "-1585781564882007777", "42"]);
  const pick = fsPickRules(rules, "Antivirus Not Running; windows; 999; ");
  assert.deepEqual(pick.rules.map((r) => r.ruleId), ["-1585781564882007777", "7269473298755804321", "42"]);
  assert.deepEqual(pick.missing, ["999"]); assert.deepEqual(pick.ambiguous, ["windows"]);
  const h = fsHosts(fsJson(hosts));
  const b = fromForescout(h, new Map([["-1585781564882007777", [h[1]]]]), [pick.rules[0]], "fs");
  assert.deepEqual(b.assets.map((a) => [a.ref, a.ip, a.mac]), [["fs:170525084", "192.0.2.156", "00:50:56:8b:00:7f"], ["fs:170524982", "192.0.2.54", null], ["fs:170524983", null, null]]);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity, o.title]), [["170524982|rule:-1585781564882007777", true, "medium", "Antivirus Compliance: Antivirus Not Running"]]);
  assert.equal(b.obs[0].raw.benchmark, "forescout:-1585781564882007777");
  assert.deepEqual(b.coverage, [{ assetRefs: ["fs:170525084", "fs:170524982", "fs:170524983"], scope: "config:forescout:-1585781564882007777" }]);
  assert.throws(() => fsHosts({ value: [] }), /Expecting a Forescout Web API hosts response/);
  assert.throws(() => fsRules({}), /Expecting a Forescout Web API policies response/);
  assert.deepEqual(fromForescout(h, new Map(), [], "fs").coverage, []);
});
