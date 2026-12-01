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

test("Okta OAuth client assertion: RS256 and ES256 signatures verify, claims as Okta's guide lists them", async () => {
  const { oktaClientAssertion } = await import("../src/lib/integ-okta-core.ts");
  const { generateKeyPairSync, createVerify, verify } = await import("node:crypto");
  const dec = (p: string) => JSON.parse(Buffer.from(p, "base64url").toString());
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwt = oktaClientAssertion("0oaTESTCLIENT", "https://example.okta.test/oauth2/v1/token", rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), { kid: "k1", now: 1_800_000_000_000 });
  const [h, p, sig] = jwt.split(".");
  assert.deepEqual(dec(h), { alg: "RS256", typ: "JWT", kid: "k1" });
  const c = dec(p);
  assert.deepEqual([c.iss, c.sub, c.aud, c.iat, c.exp], ["0oaTESTCLIENT", "0oaTESTCLIENT", "https://example.okta.test/oauth2/v1/token", 1_800_000_000, 1_800_000_300]);
  assert.match(c.jti, /^[0-9a-f-]{36}$/);
  assert.ok(createVerify("sha256").update(`${h}.${p}`).verify(rsa.publicKey, Buffer.from(sig, "base64url")));
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = ec.privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n");
  assert.ok(!pem.includes("\n") && pem.includes("\\n"), "a PEM kept on one line in an environment variable");
  const [h2, p2, s2] = oktaClientAssertion("0oaX", "https://example.okta.test/oauth2/v1/token", pem).split(".");
  assert.equal(dec(h2).alg, "ES256"); assert.equal(dec(h2).kid, undefined);
  assert.equal(Buffer.from(s2, "base64url").length, 64, "raw r||s, as JWS requires");
  assert.ok(verify("sha256", Buffer.from(`${h2}.${p2}`), { key: ec.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s2, "base64url")));
  assert.throws(() => oktaClientAssertion("x", "y", generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString()), /RSA or an EC/);
});
