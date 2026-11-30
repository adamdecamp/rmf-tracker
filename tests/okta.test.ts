import { test } from "node:test";
import assert from "node:assert/strict";
import { fromOktaUsers, oktaUsers, nextLink } from "../src/lib/integ-okta-core.ts";

const now = new Date("2026-11-30T00:00:00Z");
const u = (o: Record<string, unknown>) => ({ id: "00u1", status: "ACTIVE", created: "2025-01-01T00:00:00.000Z", activated: "2025-01-02T00:00:00.000Z", lastLogin: "2026-11-20T00:00:00.000Z", profile: { login: "Pat@example.test", email: "pat@example.test" }, ...o });

test("Okta accounts: identities for all; the inactivity check on accounts in use; staged, provisioned and suspended inventoried only", () => {
  const b = fromOktaUsers([u({}), u({ id: "00u2", profile: { login: "old@example.test" }, lastLogin: "2026-03-01T00:00:00.000Z" }), u({ id: "00u3", status: "LOCKED_OUT", profile: { login: "never@example.test" }, lastLogin: null }),
    u({ id: "00u4", status: "SUSPENDED", profile: { login: "susp@example.test" } }), u({ id: "00u5", status: "STAGED", profile: { login: "staged@example.test" } }), { id: "x" }], "TEST", { days: 90, now });
  assert.equal(b.identities.length, 5);
  assert.deepEqual(b.identities[0], { ref: "pat@example.test", account: "pat", domain: "example.test", upn: "Pat@example.test" });
  assert.deepEqual(b.obs.map((o) => [o.identityRef, o.open]), [["pat@example.test", false], ["old@example.test", true], ["never@example.test", true]]);
  assert.match(b.obs[2].description, /No login recorded \(activated 2025-01-02/);
  assert.ok(b.warnings.some((w) => /2 account\(s\) staged, provisioned but not activated, or suspended/.test(w)) && b.warnings.some((w) => /without an id or login/.test(w)));
  assert.equal(nextLink('<https://ex.okta.com/api/v1/users?limit=200>; rel="self", <https://ex.okta.com/api/v1/users?after=00u5&limit=200>; rel="next"'), "https://ex.okta.com/api/v1/users?after=00u5&limit=200");
  assert.equal(nextLink('<https://ex.okta.com/api/v1/users>; rel="self"'), null);
  assert.throws(() => oktaUsers({}), /JSON array of Okta users/);
});
