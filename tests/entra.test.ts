import { test } from "node:test";
import assert from "node:assert/strict";
import { fromEntraUsers, lastSignIn, entraUsers } from "../src/lib/integ-entra-core.ts";

const now = new Date("2026-11-30T00:00:00Z");
const u = (o: Record<string, unknown>) => ({ id: "u1", userPrincipalName: "Pat@corp.example.test", displayName: "Pat", accountEnabled: true, userType: "Member", createdDateTime: "2025-01-01T00:00:00Z",
  onPremisesSyncEnabled: true, onPremisesSamAccountName: "pat", onPremisesDomainName: "corp.example.test", signInActivity: { lastSuccessfulSignInDateTime: "2026-11-20T00:00:00Z" }, ...o });

test("Entra accounts: identities for all; RAMP's inactivity check on enabled accounts; guests rated higher; no activity judged by creation", () => {
  const b = fromEntraUsers([u({}), u({ id: "u2", userPrincipalName: "old@corp.example.test", signInActivity: { lastSignInDateTime: "2026-05-01T00:00:00Z" } }),
    u({ id: "u3", userPrincipalName: "guest#EXT#@corp.example.test", userType: "Guest", signInActivity: null, createdDateTime: "2026-01-01T00:00:00Z", onPremisesSamAccountName: null, onPremisesDomainName: null }),
    u({ id: "u4", userPrincipalName: "gone@corp.example.test", accountEnabled: false }), u({ id: "u5", userPrincipalName: "new@corp.example.test", signInActivity: null, createdDateTime: "2026-11-25T00:00:00Z" }), { id: "x" }], "TEST", { days: 90, signIns: true, now });
  assert.equal(b.identities.length, 5);
  assert.deepEqual(b.identities[0], { ref: "pat@corp.example.test", account: "pat", domain: "corp.example.test", upn: "Pat@corp.example.test" });
  assert.deepEqual(b.obs.map((o) => [o.identityRef, o.open, o.severity]), [["pat@corp.example.test", false, "info"], ["old@corp.example.test", true, "low"], ["guest#ext#@corp.example.test", true, "medium"], ["new@corp.example.test", false, "info"]]);
  assert.match(b.obs[2].description, /No sign-in recorded by Microsoft/);
  assert.ok(b.warnings.some((w) => /1 disabled account/.test(w)) && b.warnings.some((w) => /2 enabled account\(s\) have no sign-in recorded/.test(w)));
  const skip = fromEntraUsers([u({})], "TEST", { days: 90, signIns: false, now });
  assert.equal(skip.obs.length, 0); assert.ok(skip.warnings.some((w) => /AuditLog\.Read\.All/.test(w)));
  assert.equal(lastSignIn({ lastSignInDateTime: "2026-11-29T00:00:00Z", lastSuccessfulSignInDateTime: "2026-11-01T00:00:00Z" }), "2026-11-01T00:00:00.000Z", "successful sign-in preferred when known");
  assert.equal(lastSignIn({ lastSignInDateTime: "2026-11-02T00:00:00Z", lastNonInteractiveSignInDateTime: "2026-11-05T00:00:00Z" }), "2026-11-05T00:00:00.000Z");
  assert.throws(() => entraUsers({}), /users response/);
});
