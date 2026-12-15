// OpenID Connect relying party: authorization code flow with PKCE (RFC 7636), state and nonce,
// and ID token validation (OIDC Core 1.0 §3.1.3.7) using node:crypto. No third-party dependency.
import crypto from "node:crypto";
import { isRecord, strField } from "./guards-core.ts";

export const b64url = (b: Buffer) => b.toString("base64url");
export const randomToken = (bytes = 32) => b64url(crypto.randomBytes(bytes));

/**
 * Whether the state the IdP sent back is the one this browser was given when it started signing in. Without this
 * check, someone could start a sign-in with their own IdP account and send the callback link to another person, who
 * would then be signed in to RAMP as them (login CSRF).
 */
export function stateMatches(fromBrowser: string | undefined, fromIdp: string) {
  if (!fromBrowser || !fromIdp) return false;
  const a = Buffer.from(fromBrowser), b = Buffer.from(fromIdp);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function pkcePair() {
  const verifier = randomToken(48);
  return { verifier, challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) };
}

export type Discovery = { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string; end_session_endpoint?: string; id_token_signing_alg_values_supported?: string[] };
export type Jwk = crypto.JsonWebKey & { kid?: string; use?: string; alg?: string; kty: string };

const noSlash = (u: string) => u.replace(/\/+$/, "");
/** Plain http is allowed only for a loopback IdP (testing); everything else must be https. */
export function allowedUrl(u: string, loopbackOk: boolean) {
  let p: URL;
  try { p = new URL(u); } catch { return false; }
  if (p.protocol === "https:") return true;
  return loopbackOk && p.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(p.hostname);
}
export const isLoopback = (u: string) => { try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(u).hostname); } catch { return false; } };

export function checkDiscovery(doc: unknown, issuer: string): Discovery {
  const d = doc as Partial<Discovery>;
  if (!d || typeof d !== "object") throw new Error("The IdP discovery document is not JSON.");
  if (typeof d.issuer !== "string" || noSlash(d.issuer) !== noSlash(issuer)) throw new Error(`The IdP reports issuer "${String(d.issuer)}", not "${issuer}".`);
  const lb = isLoopback(issuer);
  for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const) if (typeof d[k] !== "string" || !allowedUrl(d[k]!, lb)) throw new Error(`The IdP ${k} is missing or not https.`);
  if (d.end_session_endpoint && !allowedUrl(d.end_session_endpoint, lb)) delete d.end_session_endpoint;
  return d as Discovery;
}

export function authorizationUrl(d: Discovery, o: { clientId: string; redirectUri: string; scope: string; state: string; nonce: string; challenge: string }) {
  const u = new URL(d.authorization_endpoint);
  for (const [k, v] of Object.entries({ response_type: "code", client_id: o.clientId, redirect_uri: o.redirectUri, scope: o.scope, state: o.state, nonce: o.nonce, code_challenge: o.challenge, code_challenge_method: "S256" })) u.searchParams.set(k, v);
  return u.toString();
}

const ALGS: Record<string, { hash: string; kty: string; pss?: boolean; size?: number }> = {
  RS256: { hash: "sha256", kty: "RSA" }, RS384: { hash: "sha384", kty: "RSA" }, RS512: { hash: "sha512", kty: "RSA" },
  PS256: { hash: "sha256", kty: "RSA", pss: true, size: 32 }, PS384: { hash: "sha384", kty: "RSA", pss: true, size: 48 }, PS512: { hash: "sha512", kty: "RSA", pss: true, size: 64 },
  ES256: { hash: "sha256", kty: "EC" }, ES384: { hash: "sha384", kty: "EC" }, ES512: { hash: "sha512", kty: "EC" },
};
export const SUPPORTED_ALGS = Object.keys(ALGS);

export type Claims = Record<string, unknown> & { iss: string; sub: string; aud: string | string[]; exp: number; iat?: number; nonce?: string; azp?: string };

function parseJson(part: string, what: string) {
  try { return JSON.parse(Buffer.from(part, "base64url").toString("utf8")); } catch { throw new Error(`The ID token ${what} is not valid.`); }
}

/** Pick the signing key: by kid, or the only signing key of the right type when the token names none. */
export function selectKey(keys: Jwk[], alg: string, kid?: string): Jwk | null {
  const spec = ALGS[alg];
  if (!spec) throw new Error(`ID token algorithm ${alg} is not accepted.`);
  const usable = keys.filter((k) => k.kty === spec.kty && (!k.use || k.use === "sig") && (!k.alg || k.alg === alg));
  if (kid) return usable.find((k) => k.kid === kid) ?? null;
  return usable.length === 1 ? (usable[0] ?? null) : null;
}

/**
 * The keys of a JWKS document (RFC 7517 §5) fetched from the IdP. Entries that aren't objects with a key type are
 * dropped, so selectKey never reads a field of something that isn't a key. Null when there is no keys array.
 */
export function parseJwks(body: unknown): Jwk[] | null {
  if (!isRecord(body) || !Array.isArray(body.keys)) return null;
  return body.keys.filter((k: unknown): k is Jwk => isRecord(k) && typeof k.kty === "string");
}

/** The fields RAMP reads from the token endpoint's answer (OIDC Core 1.0 §3.1.3.3 and §3.1.3.4), when they are text. */
export function tokenResponse(body: unknown): { idToken: string | undefined; error: string | undefined; errorDescription: string | undefined } {
  return { idToken: strField(body, "id_token"), error: strField(body, "error"), errorDescription: strField(body, "error_description") };
}

export class UnknownKeyError extends Error {}

/** Verify signature and claims. Throws a readable error; returns the claims when valid. */
export function verifyIdToken(token: string, keys: Jwk[], o: { issuer: string; clientId: string; nonce: string; now?: number; skew?: number }): Claims {
  const parts = token.split(".");
  const [head = "", body = "", signature = ""] = parts;
  if (parts.length !== 3) throw new Error("The ID token is not a signed JWT.");
  const header = parseJson(head, "header") as { alg?: string; kid?: string; typ?: string; crit?: unknown };
  const spec = header.alg ? ALGS[header.alg] : undefined;
  if (!header.alg || !spec) throw new Error(`ID token algorithm ${String(header.alg)} is not accepted.`);
  if (header.crit) throw new Error("The ID token uses critical header extensions this app does not support.");
  const jwk = selectKey(keys, header.alg, header.kid);
  if (!jwk) throw new UnknownKeyError(`No IdP signing key matches the ID token${header.kid ? ` (kid ${header.kid})` : ""}.`);
  const key = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" });
  const data = Buffer.from(`${head}.${body}`);
  const sig = Buffer.from(signature, "base64url");
  const ok = spec.kty === "EC"
    ? crypto.verify(spec.hash, data, { key, dsaEncoding: "ieee-p1363" }, sig)
    : crypto.verify(spec.hash, data, spec.pss ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: spec.size } : key, sig);
  if (!ok) throw new Error("The ID token signature is not valid.");
  const c = parseJson(body, "payload") as Claims;
  const now = o.now ?? Math.floor(Date.now() / 1000), skew = o.skew ?? 120;
  if (typeof c.iss !== "string" || noSlash(c.iss) !== noSlash(o.issuer)) throw new Error("The ID token was issued by a different IdP.");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(o.clientId)) throw new Error("The ID token was issued for a different client.");
  if (aud.length > 1 && c.azp !== o.clientId) throw new Error("The ID token's authorized party is a different client.");
  if (typeof c.exp !== "number" || c.exp + skew < now) throw new Error("The ID token has expired. Check the server clock.");
  if (typeof c.iat === "number" && c.iat - skew > now) throw new Error("The ID token is dated in the future. Check the server clock.");
  if (typeof c.sub !== "string" || !c.sub) throw new Error("The ID token has no subject.");
  if (c.nonce !== o.nonce) throw new Error("The ID token nonce does not match this sign-in.");
  return c;
}

export const MATCH_FIELDS = ["username", "email", "cert_edipi", "cert_upn"] as const;
export type MatchField = (typeof MATCH_FIELDS)[number];
export const MATCH_LABEL: Record<MatchField, string> = { username: "Username", email: "Email address", cert_edipi: "DoD ID (EDIPI)", cert_upn: "UPN" };

/** Whether the IdP says the email claim is not verified (some send the flag as a string). A missing flag isn't a "no". */
export const emailUnverified = (c: Record<string, unknown>) => c.email_verified === false || c.email_verified === "false";

/** A claim as a trimmed string, or "" when missing or not a scalar. */
export function claimText(c: Record<string, unknown>, name: string) {
  const v = c[name];
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

/** A username for a new account from the matching claim: the local part of an address, limited to allowed characters. */
export function usernameFrom(value: string) {
  const base = (value.includes("@") ? (value.split("@")[0] ?? "") : value).replace(/[^A-Za-z0-9._-]/g, "").slice(0, 64);
  return base.length >= 3 ? base : "";
}
