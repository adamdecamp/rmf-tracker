// Okta accounts (Management API, GET /api/v1/users). Pure. Built from Okta's developer documentation: the user object
// (id, status STAGED / PROVISIONED / ACTIVE / RECOVERY / PASSWORD_EXPIRED / LOCKED_OUT / SUSPENDED / DEPROVISIONED,
// created, activated, lastLogin, profile.login ...), DEPROVISIONED users left out of the list by default, pagination
// through the Link header (rel="next" until there is none), and the SSWS API token header. Not run against a live org.

import { isObjectLike, dig } from "./guards-core.ts";
import { createPrivateKey, sign, randomUUID } from "node:crypto";
import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

export function oktaUsers(d: unknown): Record<string, unknown>[] {
  if (!Array.isArray(d)) throw new Error("Expecting a JSON array of Okta users, as GET /api/v1/users returns.");
  return d.filter(isObjectLike);
}

/** The rel="next" URL of an HTTP Link header, if any. */
export function nextLink(header: string | null): string | null {
  for (const part of (header ?? "").split(",")) {
    const m = /<([^>]+)>\s*;\s*rel="?next"?/i.exec(part.trim());
    if (m) return m[1];
  }
  return null;
}

/** Statuses of an account that can sign in, or could once its user acts (so inactivity matters); others are inventoried only. */
const IN_USE = new Set(["ACTIVE", "PASSWORD_EXPIRED", "LOCKED_OUT", "RECOVERY"]);

/**
 * Accounts as identities; for accounts in use, RAMP's inactivity check: open when the last login (or, with none, the
 * activation or creation) is older than \`days\`. STAGED, PROVISIONED (not yet activated) and SUSPENDED accounts are
 * inventoried without the check; DEPROVISIONED ones aren't listed by Okta by default.
 */
export function fromOktaUsers(list: Record<string, unknown>[], label: string, opts: { days: number; now?: Date }): Batch {
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const ids: IdentityObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, other = 0, never = 0;
  for (const u of list) {
    const id = s(u.id), login = s(dig(u.profile, "login"));
    if (!id || !login) { skipped++; continue; }
    const ref = login.toLowerCase(), [acct, dom] = ref.includes("@") ? [ref.split("@")[0], ref.split("@")[1]] : [ref, null];
    ids.push({ ref, account: acct, domain: dom, upn: login.includes("@") ? login : null });
    const status = s(u.status);
    if (!status || !IN_USE.has(status)) { other++; continue; }
    const last = iso(u.lastLogin), basis = last ?? iso(u.activated) ?? iso(u.created);
    if (!last) never++;
    if (!basis) continue;
    const inactive = basis < cut;
    obs.push(emptyObs({
      type: "configuration", identityRef: ref, sourceId: `${id}|inactive`, title: `Inactive account: ${login}`,
      description: [last ? `Last login ${last.slice(0, 10)}.` : `No login recorded (activated ${iso(u.activated)?.slice(0, 10) ?? "?"}, created ${iso(u.created)?.slice(0, 10) ?? "?"}).`, `Okta status ${status}.`, `RAMP's check: no login in ${opts.days} days.`].join(" "),
      severityOrig: null, severity: inactive ? "low" : "info", statusOrig: inactive ? `inactive over ${opts.days} days` : "active", open: inactive,
      detectedAt: now.toISOString(), observedAt: now.toISOString(), firstSeen: iso(u.created), lastSeen: last, confidence: last ? "high" : "medium",
      raw: { user_id: id, status, created: iso(u.created), activated: iso(u.activated), last_login: last, password_changed: iso(u.passwordChanged), status_changed: iso(u.statusChanged), email: s(dig(u.profile, "email")) },
    }));
  }
  if (skipped) warn.push(`${skipped} user(s) without an id or login were skipped.`);
  if (other) warn.push(`${other} account(s) staged, provisioned but not activated, or suspended: inventoried without the inactivity check.`);
  if (never) warn.push(`${never} account(s) in use have no login recorded; they are judged by when they were activated or created.`);
  return { assets: [], identities: ids, obs, coverage: [], warnings: warn, sourceLabel: label };
}

/* ---------- OAuth 2.0 for a service app (private key JWT) ---------- */
// From Okta's "Implement OAuth for Okta with a service app" guide and its client authentication reference: POST
// https://{org}/oauth2/v1/token with grant_type=client_credentials, scope, client_assertion_type
// urn:ietf:params:oauth:client-assertion-type:jwt-bearer and client_assertion, a JWT signed with the app's private key
// (RS256, RS384, RS512, ES256, ES384 or ES512) whose iss and sub are the client ID, aud the token URL, exp at most an
// hour ahead, and an optional jti (single use) and iat. The access token lasts one hour.


export const OKTA_ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** A signed client assertion: RS256 for an RSA key, ES256 / ES384 / ES512 for a P-256 / P-384 / P-521 key. */
export function oktaClientAssertion(clientId: string, tokenUrl: string, pem: string, opts: { kid?: string | undefined; now?: number } = {}): string {
  const key = createPrivateKey(pem.replace(/\\n/g, "\n"));
  const t = key.asymmetricKeyType, curve = key.asymmetricKeyDetails?.namedCurve;
  const alg = t === "rsa" ? "RS256" : t === "ec" && curve === "prime256v1" ? "ES256" : t === "ec" && curve === "secp384r1" ? "ES384" : t === "ec" && curve === "secp521r1" ? "ES512" : null;
  if (!alg) throw new Error("The Okta private key must be an RSA or an EC (P-256, P-384, P-521) key.");
  const iat = Math.floor((opts.now ?? Date.now()) / 1000);
  const header = b64u(JSON.stringify({ alg, typ: "JWT", ...(opts.kid ? { kid: opts.kid } : {}) }));
  const payload = b64u(JSON.stringify({ iss: clientId, sub: clientId, aud: tokenUrl, iat, exp: iat + 300, jti: randomUUID() }));
  const hash = alg === "ES384" ? "sha384" : alg === "ES512" ? "sha512" : "sha256";
  const sig = sign(hash, Buffer.from(`${header}.${payload}`), alg.startsWith("ES") ? { key, dsaEncoding: "ieee-p1363" } : key);
  return `${header}.${payload}.${b64u(sig)}`;
}
