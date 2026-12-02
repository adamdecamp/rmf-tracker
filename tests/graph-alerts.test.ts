import { test } from "node:test";
import assert from "node:assert/strict";
import { fromGraphAlerts, graphAlerts, graphAlertFilter } from "../src/lib/integ-graphsec-core.ts";

const alert = (o: Record<string, unknown>) => ({ id: "da1", title: "TEST Suspicious PowerShell", description: "TEST", severity: "medium", status: "new", classification: "unknown", determination: "unknown",
  serviceSource: "microsoftDefenderForEndpoint", detectionSource: "antivirus", createdDateTime: "2026-11-29T10:00:00Z", lastUpdateDateTime: "2026-11-29T11:00:00Z", firstActivityDateTime: "2026-11-29T09:58:00Z",
  alertWebUrl: "https://security.microsoft.com/alerts/da1", mitreTechniques: ["T1059.001"],
  evidence: [
    { "@odata.type": "#microsoft.graph.security.deviceEvidence", deviceDnsName: "test-ws-01.corp.example.test", mdeDeviceId: "mde-1", azureAdDeviceId: "aad-1", osPlatform: "Windows11", ipInterfaces: ["127.0.0.1", "fe80::1", "10.1.2.3"] },
    { "@odata.type": "#microsoft.graph.security.userEvidence", userAccount: { accountName: "pat", domainName: "CORP", userPrincipalName: "Pat@corp.example.test" } },
  ], ...o });

test("Graph security alerts: split by service, device and user evidence, Microsoft's severity and status enums", () => {
  const out = fromGraphAlerts([alert({}), alert({ id: "do1", serviceSource: "microsoftDefenderForOffice365", status: "resolved", classification: "falsePositive", severity: "unknown", evidence: [{ "@odata.type": "#microsoft.graph.security.ipEvidence", ipAddress: "203.0.113.9" }] }),
    alert({ id: "di1", serviceSource: "microsoftDefenderForIdentity", status: "inProgress", severity: "informational", evidence: [] }), { id: "x" }], "TEST");
  const by = new Map(out.map((x) => [x.product, x.batch]));
  assert.deepEqual([...by.keys()].sort(), ["defender_endpoint", "defender_o365", "defender_xdr"]);
  const e = by.get("defender_endpoint")!;
  assert.deepEqual([e.assets[0].ref, e.assets[0].fqdn, e.assets[0].hostname, e.assets[0].ip, e.assets[0].os], ["mde-1", "test-ws-01.corp.example.test", "test-ws-01", "10.1.2.3", "Windows11"], "loopback and link-local skipped");
  assert.deepEqual(e.identities[0], { ref: "pat@corp.example.test", account: "pat", domain: "CORP", upn: "Pat@corp.example.test" });
  assert.deepEqual([e.obs[0].open, e.obs[0].severity, e.obs[0].identityRef, e.obs[0].sourceRef], [true, "medium", "pat@corp.example.test", "https://security.microsoft.com/alerts/da1"]);
  const o = by.get("defender_o365")!.obs[0];
  assert.deepEqual([o.open, o.severity, o.assetRef, o.statusOrig], [false, null, "203.0.113.9", "resolved, classified falsePositive"]);
  const x = by.get("defender_xdr")!.obs[0];
  assert.deepEqual([x.open, x.severity, x.reviewNeeded], [true, "info", true]);
  assert.ok(out[0].batch.warnings.some((w) => /without an id or title/.test(w)));
  assert.equal(graphAlertFilter("2026-11-01T00:00:00.000Z", ["microsoftDefenderForOffice365", "bogus"]), "lastUpdateDateTime ge 2026-11-01T00:00:00.000Z and (serviceSource eq 'microsoftDefenderForOffice365')");
  assert.throws(() => graphAlerts({}), /alerts_v2 response/);
});
