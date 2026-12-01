// SailPoint Identity Security Cloud accounts, sanitized and hand-written in the shape of SailPoint's published v3
// Account schema (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSailpointAccounts, sailpointAccounts } from "../src/lib/integ-sailpoint-core.ts";

const acct = (id: string, o: Record<string, unknown>) => ({ id, name: `test.${id}`, nativeIdentity: `CN=test.${id}`, sourceId: "src1", sourceName: "TEST AD", created: "2025-01-01T00:00:00Z", modified: "2026-11-01T00:00:00Z",
  attributes: {}, authoritative: false, disabled: false, locked: false, systemAccount: false, uncorrelated: false, ...o });

test("SailPoint accounts: orphaned and leaver accounts open, disabled and correlated closed, system accounts left out", () => {
  const list = sailpointAccounts([
    acct("a1", { uncorrelated: true }),
    acct("a2", { identityId: "i2", identity: { id: "i2", type: "IDENTITY", name: "TEST Leaver" }, identityState: "INACTIVE_LONG_TERM", hasEntitlements: true }),
    acct("a3", { identityId: "i3", identityState: "ACTIVE" }),
    acct("a4", { uncorrelated: true, disabled: true }),
    acct("a5", { uncorrelated: true, isMachine: true }),
    acct("a6", { systemAccount: true }),
    { id: "a7" },
  ]);
  const b = fromSailpointAccounts(list, "accounts.json", { reportedCount: 9 });
  assert.equal(b.identities.length, 5);
  assert.deepEqual(b.identities[0], { ref: "test ad\\test.a1", account: "test.a1", domain: "test ad", upn: null });
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity, o.statusOrig, o.reviewNeeded]), [
    ["a1|account-review", true, "medium", "uncorrelated", false],
    ["a2|account-review", true, "medium", "identity INACTIVE_LONG_TERM", false],
    ["a3|account-review", false, "info", "correlated", false],
    ["a4|account-review", false, "info", "disabled", false],
    ["a5|account-review", true, "medium", "uncorrelated", true]]);
  assert.match(b.obs[1].description, /identity TEST Leaver is INACTIVE_LONG_TERM/); assert.match(b.obs[1].description, /Has entitlements/);
  for (const re of [/1 account\(s\) without an id/, /1 SailPoint system account/, /2 enabled uncorrelated \(orphaned\) account\(s\), 1 of them machine/, /1 enabled account\(s\) belong to identities SailPoint marks inactive/, /reported 9 accounts but 7 were read/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => sailpointAccounts({ value: [] }), /Expecting a JSON array of SailPoint accounts/);
});

test("SailPoint campaigns: overdue active review open, in progress and completed not, staged skipped, error for review", async () => {
  const { fromSailpointCampaigns, sailpointCampaigns } = await import("../src/lib/integ-sailpoint-core.ts");
  // Shaped like SailPoint's SlimCampaigns example in sailpoint-oss/api-specs.
  const camps = sailpointCampaigns([
    { id: "c1", name: "Manager Review", deadline: "2026-11-01T06:00:00.123Z", type: "MANAGER", status: "ACTIVE", created: "2026-10-01T19:00:27.731Z", totalCertifications: 10, completedCertifications: 3 },
    { id: "c2", name: "Search Campaign", deadline: "2026-12-26T15:42:44Z", type: "SEARCH", status: "ACTIVE", totalCertifications: 5, completedCertifications: 3 },
    { id: "c3", name: "AD Source Review", deadline: "2026-10-25T06:00:00Z", type: "SOURCE_OWNER", status: "COMPLETED", totalCertifications: 4, completedCertifications: 4 },
    { id: "c4", name: "Next quarter", deadline: "2027-02-01T00:00:00Z", type: "MANAGER", status: "STAGED" },
    { id: "c5", name: "Broken", deadline: "2026-11-01T00:00:00Z", type: "SEARCH", status: "ERROR" },
  ]);
  const b = fromSailpointCampaigns(camps, "sp", { now: new Date("2026-11-30T12:00:00Z") });
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity, o.reviewNeeded]), [["campaign:c1", true, "medium", false], ["campaign:c2", false, "info", false], ["campaign:c3", false, "info", false], ["campaign:c5", null, null, true]]);
  assert.equal(b.obs[0].statusOrig, "overdue, 7 left"); assert.match(b.obs[0].description, /3 of 10 certification\(s\) complete; deadline 2026-11-01/);
  assert.equal(b.obs[0].raw.benchmark, "sailpoint-campaigns");
  for (const re of [/1 certification campaign\(s\) past their deadline/, /1 staged, pending or canceling/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => sailpointCampaigns({ items: [] }), /Expecting a SailPoint GET \/v3\/campaigns response/);
});
