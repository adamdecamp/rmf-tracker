import { test } from "node:test";
import assert from "node:assert/strict";
import { fromIntuneDevices, intuneDevices, macOf } from "../src/lib/integ-intune-core.ts";

const dev = (o: Record<string, unknown>) => ({ id: "11111111-aaaa-bbbb-cccc-000000000001", deviceName: "TEST-LT-01", operatingSystem: "Windows", osVersion: "10.0.22631", complianceState: "noncompliant",
  azureADDeviceId: "22222222-aaaa-bbbb-cccc-000000000001", wiFiMacAddress: "001A2B3C4D5E", ethernetMacAddress: null, lastSyncDateTime: "2026-11-29T10:00:00Z", enrolledDateTime: "2026-01-02T00:00:00Z",
  userPrincipalName: "pat@example.test", managedDeviceOwnerType: "company", isEncrypted: false, jailBroken: "Unknown", ...o });

test("Intune devices: inventory, compliance as configuration findings, states per Microsoft's enum, stale devices noted", () => {
  const now = new Date("2026-11-30T00:00:00Z");
  const b = fromIntuneDevices([dev({}), dev({ id: "2", deviceName: "TEST-LT-02", complianceState: "compliant" }), dev({ id: "3", deviceName: "TEST-LT-03", complianceState: "inGracePeriod" }),
    dev({ id: "4", deviceName: "TEST-LT-04", complianceState: "error" }), dev({ id: "5", deviceName: "TEST-LT-05", complianceState: "configManager", lastSyncDateTime: "2026-09-01T00:00:00Z" }), { id: "6" }], "TEST", now);
  assert.equal(b.assets.length, 5);
  assert.deepEqual([b.assets[0].hostname, b.assets[0].mac, b.assets[0].os, b.assets[0].agentId], ["test-lt-01", "00:1a:2b:3c:4d:5e", "Windows 10.0.22631", "22222222-aaaa-bbbb-cccc-000000000001"]);
  assert.deepEqual(b.obs.map((o) => [o.assetRef, o.open, o.severity]), [["intune:11111111-aaaa-bbbb-cccc-000000000001", true, "medium"], ["intune:2", false, "info"], ["intune:3", true, "low"], ["intune:4", null, null]]);
  assert.match(b.obs[0].description, /Not encrypted/); assert.doesNotMatch(b.obs[0].description, /Jailbroken/, "Unknown is not reported as jailbroken");
  assert.ok(b.warnings.some((w) => /1 device\(s\) haven't synced/.test(w)) && b.warnings.some((w) => /1 device\(s\) report no usable compliance state/.test(w)) && b.warnings.some((w) => /without an id or name/.test(w)));
  assert.equal(macOf("00:00:00:00:00:00"), null); assert.equal(macOf("AA-BB-CC-DD-EE-FF"), "aa:bb:cc:dd:ee:ff");
  assert.equal(intuneDevices({ value: [dev({})] }).length, 1); assert.throws(() => intuneDevices({ x: 1 }), /managedDevices response/);
});
