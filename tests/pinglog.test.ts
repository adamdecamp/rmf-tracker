// PingOne audit activities, sanitized and hand-written with the fields in Ping's Audit Activities data model and action
// types from its Audit reporting events reference (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromPingActivities, pingActivities, pingLogFilter, PING_LOG_EVENTS } from "../src/lib/integ-pinglog-core.ts";

test("PingOne activities: alerts on the user resource or actor, RAMP's severity, duplicates dropped, documented filter form", () => {
  const p = pingActivities({ _links: { self: { href: "x" }, next: { href: "https://api.pingone.test/v1/environments/e/activities?cursor=abc" } }, _embedded: { activities: [
    { id: "a1", recordedAt: "2026-11-30T10:00:00.000Z", action: { type: "USER.LOCKED", description: "User Locked" }, resources: [{ type: "USER", id: "u1", name: "Pat.Doe@example.test" }], result: { status: "SUCCESS" }, actors: { client: { name: "PingOne" } } },
    { id: "a2", recordedAt: "2026-11-30T10:01:00.000Z", action: { type: "ROLE_ASSIGNMENT.CREATED", description: "Role Assignment Created" }, resources: [{ type: "ROLE_ASSIGNMENT", id: "r1" }], actors: { user: { id: "u9", name: "admin1" } }, source: { ipAddress: "198.51.100.2" } },
    { id: "a1", recordedAt: "2026-11-30T10:00:00.000Z", action: { type: "USER.LOCKED" } },
    { id: "a3", recordedAt: "2026-11-30T10:02:00.000Z", action: { type: "GROUP.CREATED" } },
  ] } });
  assert.equal(p.next, "https://api.pingone.test/v1/environments/e/activities?cursor=abc");
  const b = fromPingActivities(p.activities, "ping");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity, o.identityRef]), [["ping:a1", "alert", true, "medium", "pat.doe@example.test"], ["ping:a2", "alert", true, "medium", "admin1"], ["ping:a3", "alert", true, null, null]]);
  assert.match(b.obs[1].description, /By admin1\. Resources: ROLE_ASSIGNMENT r1\. From 198\.51\.100\.2\./);
  assert.equal(pingLogFilter("2026-11-30T00:00:00.000Z", "2026-11-30T01:00:00.000Z", "USER.LOCKED"), 'recordedAt gt "2026-11-30T00:00:00.000Z" AND recordedAt lt "2026-11-30T01:00:00.000Z" AND action.type eq "USER.LOCKED"');
  assert.throws(() => pingLogFilter("a", "b", 'USER.LOCKED" OR x eq "y'), /isn't a PingOne action type/);
  assert.ok(Object.keys(PING_LOG_EVENTS).every((t) => /^[A-Z_]+\.[A-Z_]+$/.test(t)));
  assert.throws(() => pingActivities({ activities: [] }), /Expecting a PingOne audit activities response/);
});
