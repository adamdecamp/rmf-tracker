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
