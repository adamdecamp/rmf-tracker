// Configuration Manager class output, sanitized and hand-written with the property names in Microsoft Learn's
// SMS_R_System, SMS_UpdateComplianceStatus and SMS_SoftwareUpdate references (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMecm, mecmRows, mecmTime } from "../src/lib/integ-mecm-core.ts";

const systems = { "@odata.context": "https://sms.example.test/AdminService/wmi/$metadata#SMS_R_System", value: [
  { ResourceID: 16777217, Name: "WS01", NetbiosName: "WS01", ResourceNames: ["ws01.example.test"], IPAddresses: ["169.254.1.1", "192.0.2.10", "fe80::1"], MACAddresses: ["00:15:5D:01:02:03"], OperatingSystemNameandVersion: "Microsoft Windows NT Workstation 10.0", Client: 1, Active: 1, Obsolete: 0, Decommissioned: 0, SMSUniqueIdentifier: "GUID:AAA", ClientVersion: "5.00.9128.1000" },
  { ResourceID: 16777218, Name: "WS02", NetbiosName: "WS02", Client: 0, Active: 0, Obsolete: 0 },
  { ResourceID: 16777219, Name: "OLD", NetbiosName: "OLD", Client: 1, Active: 1, Obsolete: 1 },
] };
const compliance = [
  { CI_ID: 501, MachineID: 16777217, Status: 2, LastStatusCheckTime: "/Date(1795000000000)/", LastStatusChangeTime: "20261101120000.000000+000" },
  { CI_ID: 502, MachineID: 16777217, Status: 3, LastStatusCheckTime: "2026-11-29T00:00:00Z" },
  { CI_ID: 503, MachineID: 16777217, Status: 1 },
  { CI_ID: 504, MachineID: 16777217, Status: 0 },
  { CI_ID: 501, MachineID: 99, Status: 2 },
];
const updates = { value: [
  { CI_ID: 501, ArticleID: "5000001", BulletinID: "None", LocalizedDisplayName: "2026-11 Cumulative Update (KB5000001)", SeverityName: "Critical", LocalizedInformativeURL: "https://support.example.test/kb/5000001" },
  { CI_ID: 502, ArticleID: "5000002", LocalizedDisplayName: "2026-10 Update (KB5000002)", SeverityName: "Important" },
] };

test("MECM: systems as assets, client check, required updates open, installed not, rows recognized by class", () => {
  const s = mecmRows(systems), c = mecmRows(compliance), u = mecmRows(updates);
  assert.deepEqual([s.kind, c.kind, u.kind], ["systems", "compliance", "updates"]);
  const b = fromMecm(s.rows, c.rows, u.rows, "mecm");
  assert.deepEqual(b.assets.map((a) => [a.ref, a.hostname, a.fqdn, a.ip, a.mac, a.agentId]), [["mecm:16777217", "ws01", "ws01.example.test", "192.0.2.10", "00:15:5d:01:02:03", "GUID:AAA"], ["mecm:16777218", "ws02", null, null, null, null]]);
  assert.deepEqual(b.obs.map((o) => [o.type, o.sourceId, o.open, o.severity]), [
    ["configuration", "16777217|client", false, "info"], ["configuration", "16777218|client", true, "medium"],
    ["vulnerability", "16777217|kb:5000001", true, "critical"], ["vulnerability", "16777217|kb:5000002", false, "high"],
  ]);
  assert.equal(b.obs[2].title, "Missing update: 2026-11 Cumulative Update (KB5000001)"); assert.equal(b.obs[2].pluginId, "KB5000001");
  assert.equal(b.obs[2].observedAt, new Date(1795000000000).toISOString()); assert.equal(b.obs[2].detectedAt, "2026-11-01T12:00:00.000Z");
  for (const re of [/1 obsolete or decommissioned/, /1 system\(s\) with no Configuration Manager client/, /1 "not required" and 1 "detection state unknown"/, /1 compliance row\(s\) for computers not in/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.equal(mecmTime("20261130120000.000000-300"), "2026-11-30T17:00:00.000Z");
  assert.throws(() => mecmRows({ value: [{ foo: 1 }] }), /Expecting saved SMS_R_System/);
});
