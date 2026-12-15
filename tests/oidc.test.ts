import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { stateMatches, verifyIdToken, checkDiscovery, authorizationUrl, pkcePair, selectKey, usernameFrom, claimText, allowedUrl, UnknownKeyError, parseJwks, tokenResponse, type Jwk } from "../src/lib/oidc-core.ts";

const issuer = "https://idp.example.mil/realms/dod";
const now = 1_800_000_000;
const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const pub = (k: crypto.KeyObject, kid: string): Jwk => ({ ...(k.export({ format: "jwk" }) as Jwk), kid, use: "sig" });
const keys = [pub(rsa.publicKey, "r1"), pub(ec.publicKey, "e1")];

function sign(payload: object, o: { alg?: string; kid?: string; key?: crypto.KeyObject } = {}) {
  const alg = o.alg ?? "RS256";
  const h = Buffer.from(JSON.stringify({ alg, typ: "JWT", ...(o.kid !== undefined ? { kid: o.kid } : { kid: alg.startsWith("E") ? "e1" : "r1" }) })).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const data = Buffer.from(`${h}.${p}`);
  const hash = "sha" + alg.slice(2);
  const key = o.key ?? (alg.startsWith("E") ? ec.privateKey : rsa.privateKey);
  const sig = alg.startsWith("E") ? crypto.sign(hash, data, { key, dsaEncoding: "ieee-p1363" })
    : alg.startsWith("P") ? crypto.sign(hash, data, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 })
    : alg.startsWith("H") ? crypto.createHmac("sha256", "secret").update(data).digest()
    : crypto.sign(hash, data, key);
  return `${h}.${p}.${sig.toString("base64url")}`;
}
const claims = (o: object = {}) => ({ iss: issuer, sub: "abc-123", aud: "rmf", exp: now + 300, iat: now, nonce: "n1", preferred_username: "jdoe", email: "john.doe.civ@mail.mil", ...o });
const opts = { issuer, clientId: "rmf", nonce: "n1", now };

test("valid ID tokens: RS256, PS256, ES256", () => {
  assert.equal(verifyIdToken(sign(claims()), keys, opts).sub, "abc-123");
  assert.equal(verifyIdToken(sign(claims(), { alg: "PS256" }), keys, opts).sub, "abc-123");
  assert.equal(verifyIdToken(sign(claims(), { alg: "ES256" }), keys, opts).sub, "abc-123");
  assert.equal(verifyIdToken(sign(claims({ aud: ["rmf", "other"], azp: "rmf" })), keys, opts).sub, "abc-123");
  assert.equal(verifyIdToken(sign(claims({ iss: issuer + "/" })), keys, opts).sub, "abc-123", "trailing slash");
});

test("rejected ID tokens", () => {
  const bad = (t: string, re: RegExp, o = opts) => assert.throws(() => verifyIdToken(t, keys, o), re);
  const t = sign(claims());
  const [h, p, s] = t.split(".");
  bad(`${h}.${Buffer.from(JSON.stringify(claims({ sub: "admin" }))).toString("base64url")}.${s}`, /signature is not valid/);
  bad(`${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${p}.`, /algorithm none is not accepted/);
  bad(sign(claims(), { alg: "HS256" }), /algorithm HS256 is not accepted/);
  bad(sign(claims(), { key: crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey }), /signature is not valid/);
  assert.throws(() => verifyIdToken(sign(claims(), { kid: "zz" }), keys, opts), UnknownKeyError);
  bad(sign(claims({ iss: "https://evil.example" })), /different IdP/);
  bad(sign(claims({ aud: "someone-else" })), /different client/);
  bad(sign(claims({ aud: ["rmf", "other"], azp: "other" })), /authorized party/);
  bad(sign(claims({ exp: now - 600 })), /expired/);
  bad(sign(claims({ iat: now + 900 })), /future/);
  bad(sign(claims({ nonce: "replayed" })), /nonce/);
  bad(sign(claims({ sub: "" })), /no subject/);
  bad("a.b", /not a signed JWT/);
});

test("key selection", () => {
  assert.equal(selectKey(keys, "RS256", "r1")?.kid, "r1");
  assert.equal(selectKey(keys, "RS256")?.kid, "r1", "only RSA key");
  assert.equal(selectKey([...keys, { ...keys[0], kid: "r2" }], "RS256"), null, "ambiguous without kid");
  assert.equal(selectKey([{ ...keys[0], use: "enc" }], "RS256", "r1"), null, "encryption key");
  assert.equal(selectKey([{ ...keys[0], alg: "RS512" }], "RS256", "r1"), null, "key pinned to another alg");
});

test("discovery and authorization request", () => {
  const doc = { issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/certs` };
  assert.equal(checkDiscovery(doc, issuer).token_endpoint, `${issuer}/token`);
  assert.throws(() => checkDiscovery({ ...doc, issuer: "https://evil.example" }, issuer), /reports issuer/);
  assert.throws(() => checkDiscovery({ ...doc, token_endpoint: "http://idp.example.mil/token" }, issuer), /token_endpoint/);
  assert.equal(checkDiscovery({ ...doc, issuer: "http://127.0.0.1:5556", token_endpoint: "http://127.0.0.1:5556/token", authorization_endpoint: "http://127.0.0.1:5556/a", jwks_uri: "http://127.0.0.1:5556/j" }, "http://127.0.0.1:5556").issuer, "http://127.0.0.1:5556");
  assert.ok(!allowedUrl("http://idp.example.mil", true));
  const { verifier, challenge } = pkcePair();
  assert.equal(challenge, crypto.createHash("sha256").update(verifier).digest("base64url"));
  const u = new URL(authorizationUrl(checkDiscovery(doc, issuer), { clientId: "rmf", redirectUri: "https://rmf.example.mil/api/auth/oidc/callback", scope: "openid profile email", state: "s", nonce: "n", challenge }));
  assert.deepEqual(Object.fromEntries(u.searchParams), { response_type: "code", client_id: "rmf", redirect_uri: "https://rmf.example.mil/api/auth/oidc/callback", scope: "openid profile email", state: "s", nonce: "n", code_challenge: challenge, code_challenge_method: "S256" });
});

test("claims to account fields", () => {
  assert.equal(claimText({ upn: " John.Doe@mail.mil " }, "upn"), "John.Doe@mail.mil");
  assert.equal(claimText({ edipi: 1234567890 }, "edipi"), "1234567890");
  assert.equal(claimText({ groups: ["a"] }, "groups"), "");
  assert.equal(usernameFrom("john.doe.civ@mail.mil"), "john.doe.civ");
  assert.equal(usernameFrom("a@x"), "");
  assert.equal(usernameFrom("Jane Q. Public"), "JaneQ.Public");
});

test("the callback's state must be the one this browser was given (login CSRF)", () => {
  assert.equal(stateMatches("abc123", "abc123"), true);
  assert.equal(stateMatches(undefined, "abc123"), false, "no cookie: the sign-in started in another browser");
  assert.equal(stateMatches("abc123", "abc124"), false);
  assert.equal(stateMatches("abc", "abc123"), false);
  assert.equal(stateMatches("", ""), false);
});

test("JWKS from the IdP: a keys array is required; entries that aren't keys are dropped", () => {
  assert.deepEqual(parseJwks({ keys }), keys);
  assert.deepEqual(parseJwks({ keys: [null, "x", 3, [], { use: "sig" }, keys[0]] }), [keys[0]]);
  assert.deepEqual(parseJwks({ keys: [] }), []);
  for (const bad of [null, "x", [], {}, { keys: "x" }, { keys: {} }]) assert.equal(parseJwks(bad), null);
});

test("token endpoint answer: only text fields are read", () => {
  assert.deepEqual(tokenResponse({ id_token: "a.b.c", token_type: "Bearer" }), { idToken: "a.b.c", error: undefined, errorDescription: undefined });
  assert.deepEqual(tokenResponse({ error: "invalid_grant", error_description: "expired" }), { idToken: undefined, error: "invalid_grant", errorDescription: "expired" });
  assert.deepEqual(tokenResponse({ id_token: 7, error: { x: 1 }, error_description: ["x"] }), { idToken: undefined, error: undefined, errorDescription: undefined });
  assert.deepEqual(tokenResponse(null), { idToken: undefined, error: undefined, errorDescription: undefined });
});
