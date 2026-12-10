import "server-only";
import crypto from "node:crypto";
import { all, get, run, getSetting, setSetting } from "./db";
import { audit, canView, type User } from "./auth";
import { robGateOn, robStatus } from "./access";
import { PREFIX, DEFAULT_MAX_DAYS, LIMIT_MAX_DAYS, allows, createProblem, useProblem, bearer, type Scope } from "./api-core";
import { shownError, errorRef } from "./error-core";
export * from "./api-core";

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");

export function apiSettings() {
  const d = Number(getSetting("api_max_days"));
  return { enabled: getSetting("api_enabled") === "1", maxDays: Number.isInteger(d) && d >= 1 && d <= LIMIT_MAX_DAYS ? d : DEFAULT_MAX_DAYS };
}
export function saveApiSettings(a: User, enabled: boolean, maxDays: number) {
  if (!a.is_admin) throw new Error("Only an administrator can change API settings.");
  if (!Number.isInteger(maxDays) || maxDays < 1 || maxDays > LIMIT_MAX_DAYS) throw new Error(`The longest token lifetime is 1 to ${LIMIT_MAX_DAYS} days.`);
  setSetting("api_enabled", enabled ? "1" : "0");
  setSetting("api_max_days", String(maxDays));
  audit(a, "Changed API settings", { details: { enabled, maxDays } });
}

export type Token = { id: number; user_id: number; username: string; name: string; prefix: string; scope: string; created_at: string; expires_at: string; last_used_at: string | null; last_used_ip: string | null; revoked_at: string | null };
const SELECT = "SELECT t.id, t.user_id, u.username, t.name, t.prefix, t.scope, t.created_at, t.expires_at, t.last_used_at, t.last_used_ip, t.revoked_at FROM api_tokens t JOIN users u ON u.id = t.user_id";
export const myTokens = (u: User) => all<Token>(`${SELECT} WHERE t.user_id = ? ORDER BY t.revoked_at IS NOT NULL, t.id DESC`, u.id);
export const allTokens = () => all<Token>(`${SELECT} WHERE t.revoked_at IS NULL AND t.expires_at > ? ORDER BY t.id DESC`, now());

/** Create a token; the secret is returned once and only its hash is kept. */
export function createToken(u: User, name: string, scope: string, days: number) {
  const s = apiSettings();
  const active = get<{ n: number }>("SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?", u.id, now())!.n;
  const p = createProblem({ name, scope, days, maxDays: s.maxDays, enabled: s.enabled, active });
  if (p) throw new Error(p);
  const secret = PREFIX + crypto.randomBytes(33).toString("base64url");
  const expires = new Date(Date.now() + days * 86400000).toISOString().slice(0, 19).replace("T", " ");
  const id = Number(run("INSERT INTO api_tokens(user_id, name, prefix, token_hash, scope, expires_at) VALUES (?,?,?,?,?,?)", u.id, name.trim().slice(0, 100), secret.slice(0, 12), hash(secret), scope, expires).lastInsertRowid);
  audit(u, "Created API token", { entity: "api_token", id, details: { name: name.trim(), scope, expires } });
  return secret;
}

export function revokeToken(u: User, id: number) {
  const t = get<{ user_id: number; name: string; revoked_at: string | null }>("SELECT user_id, name, revoked_at FROM api_tokens WHERE id = ?", id);
  if (!t || (t.user_id !== u.id && !u.is_admin)) throw new Error("Token not found.");
  if (t.revoked_at) throw new Error("That token is already revoked.");
  run("UPDATE api_tokens SET revoked_at = datetime('now'), revoked_by = ? WHERE id = ?", u.id, id);
  audit(u, "Revoked API token", { entity: "api_token", id, details: { name: t.name, by_admin: t.user_id !== u.id || undefined } });
}

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const fail = (status: number, error: string) => json({ error }, status);

export type ApiCaller = { user: User; tokenId: number; via: string };

/**
 * Authenticate a request by its bearer token and check the scope. Returns the caller, or a JSON error Response.
 * The token acts as its owner: the same system visibility and role checks apply as in the app.
 */
export function authenticate(req: Request, need: Scope): ApiCaller | Response {
  const secret = bearer(req.headers.get("authorization"));
  if (!secret) return fail(401, "Send a personal access token as: Authorization: Bearer rmft_…");
  const t = get<{ id: number; user_id: number; prefix: string; scope: string; revoked_at: string | null; expires_at: string; active: number }>(
    "SELECT t.id, t.user_id, t.prefix, t.scope, t.revoked_at, t.expires_at, u.active FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?", hash(secret));
  const p = useProblem(t, now(), apiSettings().enabled);
  if (p) { audit(null, "API request refused", { details: { reason: p, token: t?.prefix ?? secret.slice(0, 12) } }); return fail(401, p); }
  if (!allows(t!.scope, need)) return fail(403, `This token has the ${t!.scope} scope; this request needs ${need}.`);
  const user = get<User>("SELECT * FROM users WHERE id = ?", t!.user_id)!;
  if (user.external_org) return fail(403, "An external assessor's account can't use the API.");
  if (robGateOn() && !robStatus(user.id).current) return fail(403, "Acknowledge the current rules of behavior in the app before using the API.");
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || null;
  run("UPDATE api_tokens SET last_used_at = datetime('now'), last_used_ip = ? WHERE id = ?", ip ? ip.slice(0, 64) : null, t!.id);
  return { user, tokenId: t!.id, via: `API token ${t!.prefix}…` };
}

/** The system named in the path, if the caller can see it. */
export function systemFor(c: ApiCaller, raw: string) {
  const id = Number(raw);
  const s = Number.isInteger(id) ? get<{ id: number; name: string; acronym: string | null; disposed_at: string | null }>("SELECT id, name, acronym, disposed_at FROM systems WHERE id = ?", id) : undefined;
  return s && canView(c.user, s.id) ? s : null;
}
export const notFound = () => fail(404, "No such system, or you don't have a role on it.");
export const badRequest = (e: unknown) => {
  const ref = errorRef(), shown = shownError(e, ref);
  if (shown.internal) console.error(`[${ref}] API: ${shown.detail}`, e instanceof Error ? e.stack : "");
  return fail(shown.internal ? 500 : 400, shown.text);
};
