// Single sign-on end to end against a small IdP on loopback (http is allowed there): discovery, the authorization
// redirect, the code exchange with PKCE, ID token checks, and how the verified identity finds, links or creates an
// account. Every value is synthetic.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { get, run, setSetting } from "../../src/lib/db.ts";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", use: "sig", alg: "RS256" };
let issuer = "", claims: Record<string, unknown> = {};
const codes = new Map<string, { nonce: string; challenge: string }>();
let server: http.Server;

const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
function idToken(c: Record<string, unknown>) {
  const head = b64({ alg: "RS256", kid: "test-key", typ: "JWT" }), body = b64(c);
  return `${head}.${body}.${crypto.sign("sha256", Buffer.from(`${head}.${body}`), privateKey).toString("base64url")}`;
}

before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url!, issuer);
    const json = (code: number, x: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); };
    if (u.pathname === "/.well-known/openid-configuration")
      return json(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` });
    if (u.pathname === "/jwks") return json(200, { keys: [jwk] });
    if (u.pathname === "/token") {
      let raw = "";
      req.on("data", (d) => (raw += d));
      req.on("end", () => {
        const f = new URLSearchParams(raw), c = codes.get(f.get("code") ?? "");
        const verifierOk = c && crypto.createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") === c.challenge;
        if (!c || !verifierOk) return json(400, { error: "invalid_grant" });
        codes.delete(f.get("code")!);
        const now = Math.floor(Date.now() / 1000);
        json(200, { id_token: idToken({ iss: issuer, aud: "ramp-test", iat: now, exp: now + 300, nonce: c.nonce, ...claims }) });
      });
      return;
    }
    json(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const [k, v] of Object.entries({ oidc_enabled: "1", oidc_issuer: issuer, oidc_client_id: "ramp-test", oidc_auth_method: "none", app_base_url: "https://ramp.test", oidc_provision: "0" }))
    setSetting(k, v);
});
after(() => server.close());

/** Sign in as the IdP user with these claims: start, "authenticate" at the IdP, and come back with the code. */
async function signIn(c: Record<string, unknown>) {
  const { startLogin, finishLogin } = await import("../../src/lib/oidc.ts");
  claims = c;
  const start = await startLogin(), url = new URL(start.url);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), "https://ramp.test/api/auth/oidc/callback");
  const code = crypto.randomBytes(12).toString("hex");
  codes.set(code, { nonce: url.searchParams.get("nonce")!, challenge: url.searchParams.get("code_challenge")! });
  return finishLogin(new URLSearchParams({ state: url.searchParams.get("state")!, code }), start.state);
}
const account = (username: string) => get<{ id: number; email: string | null; oidc_sub: string | null }>("SELECT id, email, oidc_sub FROM users WHERE username = ?", username);

test("signs in an existing account by username and links it to the IdP identity", async () => {
  setSetting("oidc_match_claim", "preferred_username"); setSetting("oidc_match_field", "username");
  run("INSERT INTO users(username, display_name, password_hash) VALUES ('sso.alice', 'Alice', 'x')");
  const u = await signIn({ sub: "alice-1", preferred_username: "SSO.Alice" });
  assert.equal(u.username, "sso.alice");
  assert.equal(account("sso.alice")!.oidc_sub, "alice-1");
  // Later sign-ins go by the linked subject, whatever the username claim says.
  assert.equal((await signIn({ sub: "alice-1", preferred_username: "renamed" })).username, "sso.alice");
  // Another identity claiming the same username can't take the linked account.
  await assert.rejects(signIn({ sub: "mallory-1", preferred_username: "sso.alice" }), /already linked/);
});

test("a sign-in response can be used once, and only with its state", async () => {
  const { startLogin, finishLogin } = await import("../../src/lib/oidc.ts");
  claims = { sub: "alice-1" };
  const start = await startLogin(), url = new URL(start.url), state = url.searchParams.get("state")!;
  await assert.rejects(finishLogin(new URLSearchParams({ state: "not-the-state", code: "x" }), "not-the-state"), /expired or was already used/);
  const code = "replay-code";
  codes.set(code, { nonce: url.searchParams.get("nonce")!, challenge: url.searchParams.get("code_challenge")! });
  assert.equal((await finishLogin(new URLSearchParams({ state, code }), start.state)).username, "sso.alice");
  await assert.rejects(finishLogin(new URLSearchParams({ state, code }), start.state), /expired or was already used/);
});

test("an email the IdP hasn't verified doesn't find or create an account", async () => {
  setSetting("oidc_match_claim", "email"); setSetting("oidc_match_field", "email");
  run("INSERT INTO users(username, display_name, email, password_hash, is_admin) VALUES ('sso.admin', 'Admin', 'admin@ramp.test', 'x', 1)");
  for (const flag of [false, "false"])
    await assert.rejects(signIn({ sub: `attacker-${flag}`, email: "admin@ramp.test", email_verified: flag }), /has not verified your email/);
  assert.equal(account("sso.admin")!.oidc_sub, null);
  setSetting("oidc_provision", "1");
  await assert.rejects(signIn({ sub: "new-unverified", email: "nobody@ramp.test", email_verified: false }), /has not verified your email/);
  assert.equal(get("SELECT 1 AS x FROM users WHERE email = 'nobody@ramp.test'"), undefined);
  // Verified, or with no flag at all (many IdPs only send verified addresses), the address matches as before.
  assert.equal((await signIn({ sub: "admin-1", email: "Admin@ramp.test", email_verified: true })).username, "sso.admin");
  const created = await signIn({ sub: "bob-1", email: "bob@ramp.test", name: "Bob Example" });
  assert.equal(created.username, "bob");
  assert.equal(account("bob")!.email, "bob@ramp.test");
  setSetting("oidc_provision", "0");
});

test("an email shared by two accounts links neither", async () => {
  setSetting("oidc_match_claim", "email"); setSetting("oidc_match_field", "email");
  run("INSERT INTO users(username, display_name, email, password_hash) VALUES ('jsmith', 'J Smith', 'j.smith@ramp.test', 'x')");
  run("INSERT INTO users(username, display_name, email, password_hash, is_admin) VALUES ('jsmith.adm', 'J Smith (admin)', 'J.Smith@ramp.test', 'x', 1)");
  await assert.rejects(signIn({ sub: "jsmith-1", email: "j.smith@ramp.test", email_verified: true }), /More than one account has the email address/);
  assert.equal(account("jsmith")!.oidc_sub, null);
  assert.equal(account("jsmith.adm")!.oidc_sub, null);
});

test("provisioning off: an unknown identity is refused, and a disabled account can't sign in", async () => {
  setSetting("oidc_match_claim", "preferred_username"); setSetting("oidc_match_field", "username");
  await assert.rejects(signIn({ sub: "stranger-1", preferred_username: "stranger" }), /No account matches stranger/);
  run("UPDATE users SET active = 0 WHERE username = 'sso.alice'");
  await assert.rejects(signIn({ sub: "alice-1" }), /disabled/);
});
