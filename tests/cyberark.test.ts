// CyberArk Get accounts responses, sanitized and hand-written in the shape of CyberArk's documented result (not real
// data; the secret values are placeholders that must never come through).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromCyberarkAccounts, cyberarkAccountsPage } from "../src/lib/integ-cyberark-core.ts";

const acct = (id: string, sm: Record<string, unknown>, o: Record<string, unknown> = {}) => ({ id, name: `TEST-${id}`, address: "srv01.example.test", userName: `adm-${id}`, platformId: "WinServerLocal", safeName: "TEST-Safe",
  secretType: "password", secret: "TEST-NOT-A-SECRET", platformAccountProperties: {}, secretManagement: { automaticManagementEnabled: true, status: "Success", lastModifiedTime: 1796000000, lastVerifiedTime: 1796000000, ...sm }, createdTime: 1700000000, ...o });

test("CyberArk accounts: the secret is dropped; unmanaged and failing accounts open; deleted ones left out", () => {
  const p = cyberarkAccountsPage({ value: [acct("1", {}), acct("2", { automaticManagementEnabled: false, manualManagementReason: "TEST legacy app" }), acct("3", { status: "Failure" }), acct("4", { status: "inProcess" }), acct("5", {}, { deletionTime: 1796000000 }), { id: "6" }], count: 8, nextLink: "x" });
  assert.ok(!JSON.stringify(p.accounts).includes("TEST-NOT-A-SECRET"), "the secret never leaves the page parser");
  const b = fromCyberarkAccounts(p.accounts, "cyberark", { reportedCount: p.count });
  assert.deepEqual(b.identities[0], { ref: "srv01.example.test\\adm-1", account: "adm-1", domain: "srv01.example.test", upn: null });
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity]), [["1|secret-management", false, "info"], ["2|secret-management", true, "medium"], ["3|secret-management", true, "medium"], ["4|secret-management", false, "info"]]);
  assert.match(b.obs[1].description, /Automatic management by the CPM is disabled \(reason: TEST legacy app\)/);
  assert.match(b.obs[2].description, /last management action failed/);
  assert.equal(b.obs[0].lastSeen, new Date(1796000000 * 1000).toISOString(), "epoch seconds");
  assert.ok(!JSON.stringify(b).includes("TEST-NOT-A-SECRET"));
  for (const re of [/1 account\(s\) without an id/, /1 deleted account/, /1 account\(s\) with automatic CPM management disabled/, /1 account\(s\) whose last CPM action failed/, /reported 8 accounts but 6 were read/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => cyberarkAccountsPage([]), /Expecting a CyberArk Get accounts response/);
});
