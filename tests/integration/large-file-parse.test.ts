// File connectors gather rows with a loop, not push(...rows): a spread of 200k rows throws RangeError.
import { test } from "node:test";
import assert from "node:assert/strict";
import { impl } from "../../src/lib/integ-connectors.ts";
import type { Connector } from "../../src/lib/integ.ts";

const c = {} as Connector;

const N = 200_000;

test("MECM file of 200k systems parses without a stack overflow", () => {
  const value = Array.from({ length: N }, (_, i) => ({ ResourceID: 16777217 + i, Name: `WS${i}`, NetbiosName: `WS${i}`, Client: 1, Active: 1, Obsolete: 0 }));
  const data = Buffer.from(JSON.stringify({ "@odata.context": "https://sms.example.test/AdminService/wmi/$metadata#SMS_R_System", value }));
  const parsed = impl("mecm_json")!.parse!([{ name: "systems.json", data }], c);
  assert.equal(parsed[0].batch.assets.length, N);
});

test("Nozomi file of 200k nodes parses without a stack overflow", () => {
  const result = Array.from({ length: N }, (_, i) => ({ id: `n${i}`, ip: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, label: `node${i}`, is_disabled: false }));
  const data = Buffer.from(JSON.stringify({ result }));
  const parsed = impl("nozomi_json")!.parse!([{ name: "nodes.json", data }], c);
  assert.ok(parsed[0].batch.assets.length > 0);
});
