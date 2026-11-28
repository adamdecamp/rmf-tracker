import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { all, get, run, tx } from "./db";
import { hashEntry, GENESIS } from "./audit-chain-core";
import type { RoleId } from "./rmf";

const COOKIE = "rmf_session";
const SESSION_HOURS = 8;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

export type User = { id: number; username: string; display_name: string; email: string | null; is_admin: number; active: number };

export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}
export function verifyPassword(pw: string, stored: string) {
  const [alg, s, k] = stored.split("$");
  if (alg !== "scrypt" || !s || !k) return false;
  const key = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(k, "base64");
  return want.length === key.length && crypto.timingSafeEqual(want, key);
}
export function passwordProblem(pw: string) {
  if (pw.length < 15) return "Passwords must be at least 15 characters (IA-5(1)).";
  if (pw.length > 256) return "Password is too long.";
  return null;
}

const tokenHash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export async function createSession(userId: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_HOURS * 3600_000);
  run("INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?,?,?)", tokenHash(token), userId, expires.toISOString());
  run("DELETE FROM sessions WHERE expires_at < ?", new Date().toISOString());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.RMF_SECURE_COOKIES === "1", path: "/", expires });
}

export async function destroySession() {
  const c = await cookies();
  const t = c.get(COOKIE)?.value;
  if (t) run("DELETE FROM sessions WHERE token_hash = ?", tokenHash(t));
  c.delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const u = get<User & { expires_at: string }>(
    `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.active, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    tokenHash(t),
  );
  if (!u || !u.active || u.expires_at < new Date().toISOString()) return null;
  return u;
}

export async function requireUser(): Promise<User> {
  if (!get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/setup");
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}
/** For server actions: throws a readable error the action handler shows to the user. */
export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (!u.is_admin) throw new Error("Administrator privileges are required.");
  return u;
}
/** For pages: non-administrators get a 404 rather than learning the page exists. */
export async function requireAdminPage(): Promise<User> {
  const u = await requireUser();
  if (!u.is_admin) notFound();
  return u;
}

export function login(username: string, password: string): { user?: User; error?: string } {
  const u = get<User & { password_hash: string; failed_logins: number; locked_until: string | null }>("SELECT * FROM users WHERE username = ?", username);
  const generic = "Invalid username or password.";
  if (!u) { verifyPassword(password, hashPassword("timing-equalizer")); return { error: generic }; }
  if (!u.active) return { error: "This account is disabled." };
  if (!u.is_admin && get<{ value: string }>("SELECT value FROM settings WHERE key = 'cert_login'")?.value === "on" && get<{ value: string }>("SELECT value FROM settings WHERE key = 'cert_required'")?.value === "1")
    return { error: "This system requires CAC/PIV sign-in. Insert your card and choose “Sign in with CAC/PIV”." };
  if (!u.is_admin && get<{ value: string }>("SELECT value FROM settings WHERE key = 'oidc_enabled'")?.value === "1" && get<{ value: string }>("SELECT value FROM settings WHERE key = 'oidc_required'")?.value === "1")
    return { error: "This system requires single sign-on. Use the sign-on button above." };
  if (u.locked_until && u.locked_until > new Date().toISOString()) return { error: `Account locked after ${LOCK_AFTER} failed attempts. Try again later or ask an administrator.` };
  if (!verifyPassword(password, u.password_hash)) {
    const n = u.failed_logins + 1;
    run("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", n >= LOCK_AFTER ? 0 : n, n >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null, u.id);
    return { error: generic };
  }
  run("UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?", u.id);
  return { user: u };
}

/** Find the account bound to a CAC/PIV identity: EDIPI first, then UPN. */
export function userForCert(id: { edipi: string | null; upn: string | null }) {
  type Row = User & { failed_logins: number; locked_until: string | null };
  if (id.edipi) { const u = get<Row>("SELECT * FROM users WHERE cert_edipi = ?", id.edipi); if (u) return u; }
  if (id.upn) { const u = get<Row>("SELECT * FROM users WHERE cert_upn = ? COLLATE NOCASE", id.upn); if (u) return u; }
  return undefined;
}

/* ---------- Per-system role authorization ---------- */

export function systemRoles(userId: number, systemId: number): RoleId[] {
  return all<{ role: RoleId }>("SELECT role FROM system_roles WHERE user_id = ? AND system_id = ?", userId, systemId).map((r) => r.role);
}
export function canView(u: User, systemId: number) {
  return !!u.is_admin || systemRoles(u.id, systemId).length > 0;
}
export function hasRole(u: User, systemId: number, roles: RoleId[]) {
  if (u.is_admin) return true;
  const mine = systemRoles(u.id, systemId);
  return roles.some((r) => mine.includes(r));
}
export function assertRole(u: User, systemId: number, roles: RoleId[], what = "perform this action") {
  if (!hasRole(u, systemId, roles)) throw new Error(`You need one of these roles on this system to ${what}: ${roles.join(", ")}.`);
}

export function visibleSystemIds(u: User): number[] | "all" {
  if (u.is_admin) return "all";
  return all<{ system_id: number }>("SELECT DISTINCT system_id FROM system_roles WHERE user_id = ?", u.id).map((r) => r.system_id);
}

export function audit(u: User | null, action: string, opts: { system?: number | null; entity?: string; id?: string | number; details?: unknown } = {}) {
  // Hash-chained (AU-9): the entry's hash covers its fields and the previous entry's hash. One transaction, so the link is exact.
  tx(() => {
    const prev = get<{ hash: string | null }>("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1")?.hash ?? GENESIS;
    const row = {
      at: new Date().toISOString().slice(0, 19).replace("T", " "), user_id: u?.id ?? null, username: u?.username ?? "system", system_id: opts.system ?? null, action,
      entity: opts.entity ?? null, entity_id: opts.id == null ? null : String(opts.id), details: opts.details == null ? null : JSON.stringify(opts.details),
    };
    const id = Number(run("INSERT INTO audit_log(at, user_id, username, system_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?,?,?)",
      row.at, row.user_id, row.username, row.system_id, row.action, row.entity, row.entity_id, row.details).lastInsertRowid);
    run("UPDATE audit_log SET prev_hash = ?, hash = ? WHERE id = ?", prev, hashEntry(prev, { id, ...row }), id);
  });
  (globalThis as { __rmfAuditNudge?: () => void }).__rmfAuditNudge?.(); // audit forwarding, when configured
}
