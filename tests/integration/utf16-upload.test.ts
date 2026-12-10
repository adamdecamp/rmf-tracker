// A UTF-16 export (as Windows PowerShell saves one) is parsed, and screened for spillage as text, not as raw bytes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setSetting } from "../../src/lib/db.ts";
import { impl } from "../../src/lib/integ-connectors.ts";
import { screenFiles, SpillError } from "../../src/lib/handling.ts";
import type { Connector } from "../../src/lib/integ.ts";

const utf16 = (s: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, "utf16le")]);

test("a UTF-16 MECM export parses", () => {
  const data = utf16(JSON.stringify({ "@odata.context": "https://sms.example.test/AdminService/wmi/$metadata#SMS_R_System", value: [{ ResourceID: 1, Name: "WS01", NetbiosName: "WS01", Client: 1, Active: 1, Obsolete: 0 }] }));
  const parsed = impl("mecm_json")!.parse!([{ name: "systems.json", data }], {} as Connector);
  assert.equal(parsed[0].batch.assets.length, 1);
});

test("a spillage indicator in a UTF-16 file is caught", () => {
  setSetting("integ_spill_words", "PROJECT NIGHTJAR");
  const files = [{ name: "systems.json", data: utf16('{"value":[{"Name":"PROJECT NIGHTJAR host"}]}') }];
  assert.throws(() => screenFiles(null, { name: "TEST upload", system_id: null }, files), SpillError);
  setSetting("integ_spill_words", "");
});
