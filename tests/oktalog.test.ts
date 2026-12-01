// Okta System Log events, sanitized and hand-written with the LogEvent fields in Okta's published management OpenAPI
// and event type names from Okta's Event Types catalog (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromOktaLog, oktaLogEvents, oktaLogFilter, OKTA_LOG_EVENTS } from "../src/lib/integ-oktalog-core.ts";

test("Okta System Log: events as alerts on the user concerned, RAMP's severity table, Okta severity for others, filter built from types", () => {
  const ev = oktaLogEvents([
    { uuid: "u1", published: "2026-11-30T10:00:00.000Z", eventType: "security.threat.detected", severity: "WARN", displayMessage: "Request from suspicious actor", outcome: { result: "DENY", reason: "Malicious IP" }, actor: { id: "a1", type: "User", alternateId: "Pat.Doe@example.test" }, client: { ipAddress: "198.51.100.7", geographicalContext: { city: "Example", country: "Exampleland" } }, target: [] },
    { uuid: "u2", published: "2026-11-30T10:05:00.000Z", eventType: "user.account.privilege.grant", severity: "INFO", displayMessage: "Grant user privilege", outcome: { result: "SUCCESS" }, actor: { type: "User", alternateId: "admin@example.test" }, target: [{ type: "User", alternateId: "lee@example.test" }] },
    { uuid: "u3", published: "2026-11-30T10:06:00.000Z", eventType: "custom.something", severity: "ERROR", actor: { type: "PublicClientApp", alternateId: "app" }, target: [] },
  ]);
  const b = fromOktaLog(ev, "okta");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity, o.identityRef]), [["okta:u1", "alert", true, "high", "pat.doe@example.test"], ["okta:u2", "alert", true, "medium", "lee@example.test"], ["okta:u3", "alert", true, "medium", null]]);
  assert.match(b.obs[0].description, /outcome DENY \(Malicious IP\)\. Actor Pat\.Doe@example\.test \(User\)\. From 198\.51\.100\.7 Example, Exampleland\./);
  assert.deepEqual(b.identities.map((i) => [i.ref, i.account, i.domain]), [["pat.doe@example.test", "pat.doe", "example.test"], ["lee@example.test", "lee", "example.test"]]);
  assert.equal(oktaLogFilter(["user.account.lock", "security.request.blocked"]), 'eventType eq "user.account.lock" or eventType eq "security.request.blocked"');
  assert.throws(() => oktaLogFilter(['x" or 1 eq "1']), /Choose at least one Okta event type/);
  assert.ok(Object.keys(OKTA_LOG_EVENTS).every((t) => /^[a-z0-9_.]+$/.test(t)));
  assert.throws(() => oktaLogEvents({ value: [] }), /Expecting an Okta System Log response/);
});
