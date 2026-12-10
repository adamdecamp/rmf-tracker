import "server-only";
import { all, get, run, tx, getSetting } from "./db";
import { SYSTEM_ROLES } from "./rmf";
import { parseGroupMap, claimGroups, groupsOverage, desiredAccess, roleChanges, type Desired } from "./group-map-core";
import { audit, hashPassword, loginBanner, type User } from "./auth";
import { unitRefs } from "./orgs";
import {
  checkDiscovery, authorizationUrl, stateMatches, emailUnverified, pkcePair, randomToken, verifyIdToken, allowedUrl, isLoopback, claimText, usernameFrom, UnknownKeyError,
  MATCH_FIELDS, type Discovery, type Jwk, type Claims, type MatchField,
} from "./oidc-core";
export * from "./oidc-core";

export const CALLBACK_PATH = "/api/auth/oidc/callback";
export const STATE_MINUTES = 10;
/** The cookie that ties a sign-in to the browser that started it. */
export const STATE_COOKIE = "rmf_oidc_state";

export function oidcConfig() {
  const mf = getSetting("oidc_match_field") as MatchField;
  const am = getSetting("oidc_auth_method");
  const base = (getSetting("app_base_url") ?? "").replace(/\/+$/, "");
  return {
    enabled: getSetting("oidc_enabled") === "1",
    issuer: (getSetting("oidc_issuer") ?? "").trim(),
    clientId: getSetting("oidc_client_id") ?? "",
    authMethod: (["client_secret_basic", "client_secret_post", "none"].includes(am ?? "") ? am : "client_secret_basic") as "client_secret_basic" | "client_secret_post" | "none",
    scope: getSetting("oidc_scopes") || "openid profile email",
    matchClaim: getSetting("oidc_match_claim") || "preferred_username",
    matchField: (MATCH_FIELDS as readonly string[]).includes(mf) ? mf : ("username" as MatchField),
    provision: getSetting("oidc_provision") === "1",
    required: getSetting("oidc_required") === "1",
    label: getSetting("oidc_label") || "Sign in with SSO",
    groupsClaim: getSetting("oidc_groups_claim") || "groups",
    groupMap: getSetting("oidc_group_map") ?? "",
    requireGroup: getSetting("oidc_require_group") === "1",
    baseUrl: base,
    redirectUri: base ? base + CALLBACK_PATH : "",
  };
}
export const oidcSecretSet = () => !!process.env.RMF_OIDC_CLIENT_SECRET;
export const oidcReady = () => { const c = oidcConfig(); return c.enabled && !!c.issuer && !!c.clientId && !!c.redirectUri; };

/* The server talks only to the configured IdP: https, or http on loopback for testing. */
async function idpFetch(url: string, init?: RequestInit) {
  const { issuer } = oidcConfig();
  if (!allowedUrl(url, isLoopback(issuer))) throw new Error(`Refusing to contact ${url}: IdP endpoints must use https.`);
  let r: Response;
  try { r = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000) }); }
  catch (e) { throw new Error(`Could not reach the IdP at ${new URL(url).host}: ${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : e}`); }
  return r;
}

type Cache = { disc?: { issuer: string; doc: Discovery; at: number }; jwks?: { uri: string; keys: Jwk[]; at: number } };
const cache = () => ((globalThis as { __rmfOidc?: Cache }).__rmfOidc ??= {});

export async function discovery(force = false): Promise<Discovery> {
  const { issuer } = oidcConfig();
  if (!issuer) throw new Error("No IdP issuer is configured.");
  const c = cache();
  if (!force && c.disc && c.disc.issuer === issuer && Date.now() - c.disc.at < 3600_000) return c.disc.doc;
  const r = await idpFetch(issuer.replace(/\/+$/, "") + "/.well-known/openid-configuration");
  if (!r.ok) throw new Error(`The IdP discovery document returned HTTP ${r.status}.`);
  const doc = checkDiscovery(await r.json().catch(() => null), issuer);
  c.disc = { issuer, doc, at: Date.now() };
  return doc;
}

async function jwks(d: Discovery, refresh: boolean): Promise<Jwk[]> {
  const c = cache();
  if (!refresh && c.jwks && c.jwks.uri === d.jwks_uri && Date.now() - c.jwks.at < 3600_000) return c.jwks.keys;
  if (refresh && c.jwks && c.jwks.uri === d.jwks_uri && Date.now() - c.jwks.at < 60_000) return c.jwks.keys; // rate-limit refetch on unknown kid
  const r = await idpFetch(d.jwks_uri);
  if (!r.ok) throw new Error(`The IdP key set returned HTTP ${r.status}.`);
  const body = (await r.json().catch(() => null)) as { keys?: Jwk[] } | null;
  if (!body || !Array.isArray(body.keys)) throw new Error("The IdP key set is not valid.");
  c.jwks = { uri: d.jwks_uri, keys: body.keys, at: Date.now() };
  return body.keys;
}

/** Begin sign-in: remember state, nonce and PKCE verifier server-side, and return the IdP URL. */
export async function startLogin() {
  const cfg = oidcConfig();
  if (!oidcReady()) throw new Error("Single sign-on is not set up.");
  const d = await discovery();
  const state = randomToken(), nonce = randomToken(), { verifier, challenge } = pkcePair();
  run("DELETE FROM oidc_states WHERE created_at < datetime('now', ?)", `-${STATE_MINUTES} minutes`);
  run("INSERT INTO oidc_states(state, nonce, verifier) VALUES (?,?,?)", state, nonce, verifier);
  return { url: authorizationUrl(d, { clientId: cfg.clientId, redirectUri: cfg.redirectUri, scope: cfg.scope, state, nonce, challenge }), state };
}

async function exchange(d: Discovery, code: string, verifier: string) {
  const cfg = oidcConfig();
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri, code_verifier: verifier });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  const secret = process.env.RMF_OIDC_CLIENT_SECRET ?? "";
  if (cfg.authMethod === "client_secret_basic" && secret) headers.Authorization = "Basic " + Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(secret)}`).toString("base64");
  else { body.set("client_id", cfg.clientId); if (cfg.authMethod === "client_secret_post" && secret) body.set("client_secret", secret); }
  const r = await idpFetch(d.token_endpoint, { method: "POST", headers, body });
  const j = (await r.json().catch(() => null)) as { id_token?: string; error?: string; error_description?: string } | null;
  if (!r.ok || !j?.id_token) throw new Error(`The IdP refused the sign-in code${j?.error ? `: ${j.error}${j.error_description ? ` (${j.error_description.slice(0, 200)})` : ""}` : ` (HTTP ${r.status})`}.`);
  return j.id_token;
}

type Row = User & { oidc_iss: string | null; oidc_sub: string | null };

/** Find the account for a verified identity, link it on first use, or create it when provisioning is on. */
function accountFor(c: Claims): { user: Row; created?: boolean; linked?: boolean } {
  const cfg = oidcConfig();
  const bound = get<Row>("SELECT * FROM users WHERE oidc_iss = ? AND oidc_sub = ?", c.iss, c.sub);
  if (bound) return { user: bound };
  const val = claimText(c, cfg.matchClaim);
  if (!val) throw new Error(`The IdP did not send the "${cfg.matchClaim}" claim this app matches accounts on. Ask an administrator to check the SSO settings.`);
  // An address the IdP says it hasn't verified could be anyone's: matching on it would hand over that person's account.
  if (cfg.matchClaim === "email" && emailUnverified(c)) throw new Error("Your identity provider has not verified your email address, so it can't be used to find your account. Verify it with your identity provider, or ask an administrator.");
  // Emails (and the other match fields but username) need not be unique: a person's everyday and privileged accounts often
  // share one. Linking to whichever came first could hand the privileged account to a routine sign-in, so refuse instead.
  const matches = all<Row>(`SELECT * FROM users WHERE ${cfg.matchField} = ? COLLATE NOCASE ORDER BY id LIMIT 2`, val);
  if (matches.length > 1) throw new Error(`More than one account has the ${cfg.matchField === "email" ? "email address" : cfg.matchField} ${val}, so single sign-on can't tell which is yours. Ask an administrator to link your account.`);
  const found = matches[0];
  if (found) {
    if (found.oidc_sub) throw new Error("This account is already linked to a different single sign-on identity. Ask an administrator.");
    run("UPDATE users SET oidc_iss = ?, oidc_sub = ? WHERE id = ?", c.iss, c.sub, found.id);
    return { user: found, linked: true };
  }
  if (!cfg.provision || (cfg.matchField !== "username" && cfg.matchField !== "email")) throw new Error(`No account matches ${val}. Ask an administrator to create your account.`);
  const email = claimText(c, "email");
  const verifiedEmail = email && !emailUnverified(c) ? email : null;
  const base = usernameFrom(val) || usernameFrom(verifiedEmail ?? "");
  if (!base) throw new Error(`Cannot make a username from ${val}. Ask an administrator to create your account.`);
  let username = base;
  for (let i = 2; get("SELECT 1 AS x FROM users WHERE username = ?", username); i++) username = `${base.slice(0, 60)}${i}`;
  const name = (claimText(c, "name") || [claimText(c, "given_name"), claimText(c, "family_name")].filter(Boolean).join(" ") || val).slice(0, 200);
  const id = Number(run("INSERT INTO users(username, display_name, email, password_hash, oidc_iss, oidc_sub) VALUES (?,?,?,?,?,?)",
    username, name, cfg.matchField === "email" ? val : verifiedEmail, hashPassword(randomToken(32)), c.iss, c.sub).lastInsertRowid);
  return { user: get<Row>("SELECT * FROM users WHERE id = ?", id)!, created: true };
}

/** Complete sign-in from the IdP redirect. Returns the user to start a session for. */
export async function finishLogin(q: URLSearchParams, browserState: string | undefined): Promise<User> {
  const cfg = oidcConfig();
  if (!oidcReady()) throw new Error("Single sign-on is not set up.");
  const err = q.get("error");
  if (err) throw new Error(`The IdP did not sign you in: ${err}${q.get("error_description") ? ` (${q.get("error_description")!.slice(0, 200)})` : ""}.`);
  const state = q.get("state") ?? "", code = q.get("code") ?? "";
  if (!state || !code) throw new Error("The sign-in response is incomplete. Start again.");
  if (!stateMatches(browserState, state)) throw new Error("This sign-in was not started in this browser. Start again from the sign-in page.");
  const st = get<{ nonce: string; verifier: string; created_at: string }>("SELECT nonce, verifier, created_at FROM oidc_states WHERE state = ? AND created_at >= datetime('now', ?)", state, `-${STATE_MINUTES} minutes`);
  run("DELETE FROM oidc_states WHERE state = ?", state);
  if (!st) throw new Error("This sign-in link has expired or was already used. Start again.");
  const d = await discovery();
  const token = await exchange(d, code, st.verifier);
  let claims: Claims;
  try { claims = verifyIdToken(token, await jwks(d, false), { issuer: cfg.issuer, clientId: cfg.clientId, nonce: st.nonce }); }
  catch (e) {
    if (!(e instanceof UnknownKeyError)) throw e;
    claims = verifyIdToken(token, await jwks(d, true), { issuer: cfg.issuer, clientId: cfg.clientId, nonce: st.nonce }); // IdP rotated its keys
  }
  // Group mapping is checked before any account is created or linked.
  const map = groupRules();
  let desired: Desired | null = null, overage = false;
  if (map.rules.length) {
    overage = groupsOverage(claims, cfg.groupsClaim);
    desired = desiredAccess(claimGroups(claims[cfg.groupsClaim]), map.rules);
    if (cfg.requireGroup && overage) throw new Error("Your identity provider sent a reference to your groups instead of the list, so access cannot be checked. Ask an administrator to have the IdP send only groups assigned to this application.");
    if (cfg.requireGroup && !desired.matched) throw new Error("None of your identity provider groups grants access to RAMP. Ask an administrator.");
  }
  const { user, created, linked } = accountFor(claims);
  if (!user.active) throw new Error("This account is disabled.");
  if (created) audit(user, "Account created from single sign-on", { details: { iss: claims.iss, sub: claims.sub, username: user.username } });
  if (desired && !overage) applyGroupAccess(user, desired);
  else if (desired && overage) audit(user, "SSO group sync skipped", { details: { reason: "The IdP sent a group overage reference instead of the group list; roles were left as they were." } });
  audit(user, "Login (SSO)", { details: { iss: claims.iss, sub: claims.sub, linked: linked || undefined, acr: claims.acr, amr: claims.amr, banner: loginBanner().id } });
  return user;
}

/** For the settings page: fetch discovery and keys to show whether the IdP answers. */
export async function testIdp() {
  const d = await discovery(true);
  const keys = await jwks(d, false);
  return { issuer: d.issuer, keys: keys.filter((k) => !k.use || k.use === "sig").length, algs: d.id_token_signing_alg_values_supported ?? [], logout: !!d.end_session_endpoint };
}

/* ---------- identity-provider groups → roles ---------- */

export function groupRules() {
  return parseGroupMap(oidcConfig().groupMap, all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems"), SYSTEM_ROLES.map((r) => r.id), unitRefs());
}

/** Grant what the groups give; revoke only what groups gave earlier. The last active administrator is never removed. */
function applyGroupAccess(user: User & { admin_source?: string | null }, d: Desired) {
  const changes: string[] = [];
  tx(() => {
    const me = get<{ is_admin: number; admin_source: string | null }>("SELECT is_admin, admin_source FROM users WHERE id = ?", user.id)!;
    if (d.admin && !me.is_admin) { run("UPDATE users SET is_admin = 1, admin_source = 'sso' WHERE id = ?", user.id); changes.push("granted administrator"); }
    else if (!d.admin && me.is_admin && me.admin_source === "sso") {
      const others = get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1 AND id <> ?", user.id)!.n;
      if (others) { run("UPDATE users SET is_admin = 0, admin_source = NULL WHERE id = ?", user.id); changes.push("removed administrator"); }
      else changes.push("kept administrator: no other active administrator");
    }
    const current = all<{ system_id: number; role: string; source: string }>("SELECT system_id, role, source FROM system_roles WHERE user_id = ?", user.id);
    const { grant, revoke } = roleChanges(current, d.roles);
    for (const k of grant) { const [sid, role] = k.split("|"); run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?, 'sso')", Number(sid), user.id, role); changes.push(`granted ${role} on system ${sid}`); }
    for (const k of revoke) { const [sid, role] = k.split("|"); run("DELETE FROM system_roles WHERE system_id = ? AND user_id = ? AND role = ? AND source = 'sso'", Number(sid), user.id, role); changes.push(`removed ${role} on system ${sid}`); }
    // Unit roles follow the same rule: only grants the groups made are ever removed.
    const units = all<{ system_id: number; role: string; source: string }>("SELECT org_unit_id AS system_id, role, source FROM org_roles WHERE user_id = ?", user.id);
    const u2 = roleChanges(units, d.unitRoles);
    for (const k of u2.grant) { const [uid, role] = k.split("|"); run("INSERT OR IGNORE INTO org_roles(org_unit_id, user_id, role, source) VALUES (?,?,?, 'sso')", Number(uid), user.id, role); changes.push(`granted ${role} on unit ${uid}`); }
    for (const k of u2.revoke) { const [uid, role] = k.split("|"); run("DELETE FROM org_roles WHERE org_unit_id = ? AND user_id = ? AND role = ? AND source = 'sso'", Number(uid), user.id, role); changes.push(`removed ${role} on unit ${uid}`); }
  });
  if (changes.length) audit(user, "Roles synchronized from identity-provider groups", { details: changes });
}
