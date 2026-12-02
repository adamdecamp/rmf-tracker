// PingOne users lists, sanitized and hand-written in the shape of Ping's documented example response (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromPingUsers, pingUsersPage } from "../src/lib/integ-ping-core.ts";

const now = new Date("2026-11-30T12:00:00Z");

test("PingOne users: identities for all, inactivity on enabled accounts, account status noted, count shortfall warned", () => {
  const page = pingUsersPage({ _links: { self: { href: "https://api.pingone.test/v1/environments/x/users?limit=100" } }, count: 5, size: 4, _embedded: { users: [
    { id: "u1", username: "TEST.old@example.test", email: "test.old@example.test", enabled: true, createdAt: "2024-01-01T00:00:00.000Z", lastSignOn: { at: "2026-06-01T00:00:00.000Z", remoteIp: "192.0.2.1" }, account: { status: "OK", canAuthenticate: true }, lifecycle: { status: "ACCOUNT_OK" } },
    { id: "u2", username: "test.new", enabled: true, createdAt: "2026-11-20T00:00:00.000Z", account: { status: "LOCKED" } },
    { id: "u3", username: "test.off@example.test", enabled: false, createdAt: "2020-01-01T00:00:00.000Z" },
    { id: "u4" },
  ] } });
  assert.equal(page.next, null); assert.equal(page.count, 5);
  const b = fromPingUsers(page.users, "users.json", { days: 90, now, reportedCount: page.count });
  assert.equal(b.identities.length, 3);
  assert.deepEqual(b.identities[0], { ref: "test.old@example.test", account: "test.old", domain: "example.test", upn: "TEST.old@example.test" });
  assert.deepEqual(b.identities[1], { ref: "test.new", account: "test.new", domain: null, upn: null });
  assert.deepEqual(b.obs.map((o) => [o.identityRef, o.open, o.severity]), [["test.old@example.test", true, "low"], ["test.new", false, "info"]]);
  assert.equal(b.obs[0].lastSeen, "2026-06-01T00:00:00.000Z"); assert.equal((b.obs[0].raw as any).last_sign_on_ip, "192.0.2.1");
  assert.match(b.obs[1].description, /account status LOCKED/); assert.equal(b.obs[1].confidence, "medium");
  for (const re of [/1 user\(s\) without an id/, /1 disabled/, /1 enabled account\(s\) have no sign-on/, /other than OK/, /reported 5 users but 4 were read/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.equal(pingUsersPage({ _links: { next: { href: "https://api.pingone.test/n" } }, _embedded: { users: [] } }).next, "https://api.pingone.test/n");
  assert.throws(() => pingUsersPage([]), /Expecting a PingOne users list/);
});
