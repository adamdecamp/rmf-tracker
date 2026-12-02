// BeyondTrust Password Safe responses, sanitized and hand-written in the shape of the ManagedSystemModel and
// ManagedAccountModel in BeyondTrust's published API reference (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromBeyondTrust, btSystemsPage, btAccounts } from "../src/lib/integ-beyondtrust-core.ts";

const now = new Date("2026-11-30T12:00:00Z");
const acct = (id: number, o: Record<string, unknown>) => ({ ManagedAccountID: id, ManagedSystemID: 1, AccountName: `adm${id}`, DomainName: null, AutoManagementFlag: true, ChangeState: 0, IsChanging: false,
  LastChangeDate: "2026-11-01T00:00:00", NextChangeDate: "2026-12-01T00:00:00", ChangeFrequencyType: "xdays", ChangeFrequencyDays: 30, ...o });

test("Password Safe: asset-backed systems as assets, accounts as identities, overdue and old passwords open, busy ones not", () => {
  const sys = btSystemsPage({ TotalCount: 2, Data: [{ ManagedSystemID: 1, SystemName: "SRV01", HostName: "srv01", DnsName: "srv01.example.test", IPAddress: "10.0.0.9", AssetID: 55 }, { ManagedSystemID: 2, SystemName: "EXAMPLE", AssetID: null }] });
  const accounts = new Map([["1", btAccounts([acct(10, {}), acct(11, { NextChangeDate: "2026-11-20T00:00:00" }), acct(12, { NextChangeDate: "2026-11-20T00:00:00", ChangeState: 2 }), acct(13, { LastChangeDate: "2026-01-01T00:00:00", AutoManagementFlag: false })])],
    ["2", btAccounts({ ManagedAccountID: 20, AccountName: "svc", DomainName: "example.test", AutoManagementFlag: false, LastChangeDate: "2026-11-15T00:00:00" })]]);
  const b = fromBeyondTrust(sys.data, accounts, "bt", { maxAgeDays: 90, now });
  assert.deepEqual(b.assets.map((a) => [a.ref, a.hostname, a.fqdn, a.ip]), [["bt:1", "srv01", "srv01.example.test", "10.0.0.9"]]);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.assetRef, o.identityRef]), [["bt:10|rotation", false, "bt:1", "srv01\\adm10"], ["bt:11|rotation", true, "bt:1", "srv01\\adm11"], ["bt:12|rotation", false, "bt:1", "srv01\\adm12"],
    ["bt:13|rotation", true, "bt:1", "srv01\\adm13"], ["bt:20|rotation", false, null, "example.test\\svc"]]);
  assert.equal(b.obs[1].statusOrig, "scheduled change overdue since 2026-11-20"); assert.match(b.obs[3].statusOrig!, /over 90 days ago/);
  assert.equal(fromBeyondTrust(sys.data, accounts, "bt", { maxAgeDays: 90, flagManual: true, now }).obs.find((o) => o.sourceId === "bt:20|rotation")!.open, true);
  assert.equal(fromBeyondTrust(sys.data, accounts, "bt", { maxAgeDays: 0, now }).obs.find((o) => o.sourceId === "bt:13|rotation")!.open, false, "age check off");
  for (const re of [/1 auto-managed account\(s\) whose scheduled change/, /1 account\(s\) whose password is older than 90/, /2 account\(s\) not auto-managed \(noted, not flagged\)/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => btSystemsPage({ value: [] }), /Expecting a Password Safe Get Managed Systems response/);
});
