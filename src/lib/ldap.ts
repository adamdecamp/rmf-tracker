import "server-only";
import net from "node:net";
import tls from "node:tls";
import { all, getSetting, q, run, setSetting } from "./db";
import { audit, hashPassword, login, type User } from "./auth";
import { SYSTEM_ROLES } from "./rmf";
import { parseGroupMap, desiredAccess } from "./group-map-core";
import { applyGroupAccess } from "./group-access";
import { unitRefs } from "./orgs";
import { randomToken } from "./oidc-core";
import { bindRequest, searchRequest, startTlsRequest, unbindRequest, readTlv, parseMessage, resultText, type Entry, type Filter, type Msg } from "./ldap-ber-core";
import { checkLdapUrl, entryProfile, userFilter, signInRoute, usernameOk, ENTRY_ATTRS } from "./ldap-core";
export * from "./ldap-core";

/**
 * LDAP sign-in and account sync against the organization's directory (Active Directory or another LDAP v3 server).
 * Off until an administrator turns it on. The server talks only to the directory named in the settings, over TLS
 * (ldaps:// or StartTLS); the service account's password comes from RMF_LDAP_BIND_PASSWORD.
 */
export function ldapConfig() {
  return {
    enabled: getSetting("ldap_enabled") === "1",
    url: getSetting("ldap_url") ?? "",
    startTls: getSetting("ldap_starttls") === "1",
    verifyTls: getSetting("ldap_verify") !== "0",
    bindDn: getSetting("ldap_bind_dn") ?? "",
    baseDn: getSetting("ldap_base_dn") ?? "",
    userAttr: getSetting("ldap_user_attr") || "sAMAccountName",
    provision: getSetting("ldap_provision") === "1",
    link: getSetting("ldap_link") === "1",
    groupMap: getSetting("ldap_group_map") ?? "",
    requireGroup: getSetting("ldap_require_group") === "1",
    passwordSet: !!process.env.RMF_LDAP_BIND_PASSWORD,
  };
}
export const ldapReady = () => { const c = ldapConfig(); return c.enabled && !!c.url && !!c.baseDn && !!c.bindDn && c.passwordSet; };

const TIMEOUT_MS = 10_000;
const MAX_MESSAGE = 4 * 1024 * 1024;

/** One connection to the directory: requests go out in order and answers are matched to them by message ID. */
class Conn {
  private buf = Buffer.alloc(0);
  private nextId = 1;
  private waiting = new Map<number, { msgs: Msg[]; done: (m: Msg[]) => void; fail: (e: Error) => void; until: (m: Msg) => boolean }>();
  private dead: Error | null = null;
  private sock: net.Socket | tls.TLSSocket;
  private host: string;
  private constructor(sock: net.Socket | tls.TLSSocket, host: string) { this.sock = sock; this.host = host; this.wire(sock); }

  static async open(): Promise<Conn> {
    const c = ldapConfig();
    const u = checkLdapUrl(c.url, c.startTls);
    if ("problem" in u) throw new Error(u.problem);
    const tlsOpts = { servername: net.isIP(u.host) ? undefined : u.host, rejectUnauthorized: c.verifyTls, minVersion: "TLSv1.2" as const };
    const sock = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const s = u.tls === "ldaps" ? tls.connect({ host: u.host, port: u.port, ...tlsOpts }) : net.connect({ host: u.host, port: u.port });
      const t = setTimeout(() => { s.destroy(); reject(new Error(`The directory at ${u.host}:${u.port} did not answer within 10 seconds.`)); }, TIMEOUT_MS);
      s.once(u.tls === "ldaps" ? "secureConnect" : "connect", () => { clearTimeout(t); resolve(s); });
      s.once("error", (e) => { clearTimeout(t); reject(new Error(`Could not reach the directory at ${u.host}:${u.port}: ${e.message}`)); });
    });
    let conn = new Conn(sock, u.host);
    if (u.tls === "starttls") {
      const [r] = await conn.send(startTlsRequest(conn.id()), (m) => m.kind === "extended");
      if (r.kind !== "extended" || r.result.code !== 0) { conn.close(); throw new Error(`The directory refused StartTLS: ${r.kind === "extended" ? resultText(r.result) : "no answer"}.`); }
      conn.unwire();
      const secured = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const s = tls.connect({ socket: sock, ...tlsOpts });
        const t = setTimeout(() => { s.destroy(); reject(new Error("The TLS handshake with the directory did not finish within 10 seconds.")); }, TIMEOUT_MS);
        s.once("secureConnect", () => { clearTimeout(t); resolve(s); });
        s.once("error", (e) => { clearTimeout(t); reject(new Error(`TLS with the directory failed: ${e.message}`)); });
      });
      conn = new Conn(secured, u.host);
    }
    return conn;
  }

  private onData = (d: Buffer) => {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > MAX_MESSAGE) { this.kill(new Error("The directory sent more than this app accepts.")); return; }
    try {
      for (let t = readTlv(this.buf); t; t = readTlv(this.buf)) {
        this.buf = this.buf.subarray(t.end);
        const m = parseMessage(t);
        if (m.id === 0) { this.kill(new Error("The directory closed the connection.")); return; } // notice of disconnection
        const w = this.waiting.get(m.id);
        if (!w) continue;
        w.msgs.push(m);
        if (w.until(m)) { this.waiting.delete(m.id); w.done(w.msgs); }
      }
    } catch (e) { this.kill(e instanceof Error ? e : new Error(String(e))); }
  };
  private onErr = (e: Error) => this.kill(new Error(`The connection to the directory failed: ${e.message}`));
  private onClose = () => this.kill(new Error("The directory closed the connection."));
  private wire(s: net.Socket) { s.on("data", this.onData); s.on("error", this.onErr); s.on("close", this.onClose); }
  private unwire() { this.sock.off("data", this.onData); this.sock.off("error", this.onErr); this.sock.off("close", this.onClose); }
  private kill(e: Error) {
    if (this.dead) return;
    this.dead = e;
    for (const w of this.waiting.values()) w.fail(e);
    this.waiting.clear();
    this.sock.destroy();
  }
  private id() { return this.nextId++; }
  private send(bytes: Buffer, until: (m: Msg) => boolean): Promise<Msg[]> {
    if (this.dead) return Promise.reject(this.dead);
    const id = this.nextId - 1;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(id); reject(new Error(`The directory at ${this.host} did not answer within 10 seconds.`)); }, TIMEOUT_MS);
      this.waiting.set(id, { msgs: [], until, done: (m) => { clearTimeout(t); resolve(m); }, fail: (e) => { clearTimeout(t); reject(e); } });
      this.sock.write(bytes);
    });
  }
  /** Simple bind. Resolves true on success, false on invalid credentials; throws on anything else. */
  async bind(dn: string, password: string): Promise<boolean> {
    const [r] = await this.send(bindRequest(this.id(), dn, password), (m) => m.kind === "bind");
    if (r.kind !== "bind") throw new Error("The directory gave an unexpected answer to a bind.");
    if (r.result.code === 0) return true;
    if (r.result.code === 49) return false;
    throw new Error(`The directory refused the bind: ${resultText(r.result)}.`);
  }
  async search(base: string, filter: Filter, attrs: string[], sizeLimit = 2): Promise<Entry[]> {
    const msgs = await this.send(searchRequest(this.id(), base, filter, attrs, sizeLimit), (m) => m.kind === "searchDone");
    const done = msgs.at(-1);
    const entries = msgs.flatMap((m) => (m.kind === "entry" ? [m.entry] : []));
    if (done?.kind === "searchDone" && done.result.code !== 0 && !(done.result.code === 4 && entries.length)) throw new Error(`The directory search failed: ${resultText(done.result)}.`);
    return entries;
  }
  close() { if (!this.dead) { try { this.sock.write(unbindRequest(this.id())); } catch { /* closing anyway */ } } this.kill(new Error("closed")); }
}

/** Bind as the service account and find one person by their login name. More than one match is an error, never a guess. */
async function findUser(conn: Conn, username: string): Promise<Entry | null> {
  const c = ldapConfig();
  if (!(await conn.bind(c.bindDn, process.env.RMF_LDAP_BIND_PASSWORD ?? ""))) throw new Error("The directory refused the service account's password (RMF_LDAP_BIND_PASSWORD).");
  const found = await conn.search(c.baseDn, userFilter(c.userAttr, username), ENTRY_ATTRS);
  if (found.length > 1) throw new Error(`More than one directory entry has ${c.userAttr} = ${username}; ask an administrator.`);
  return found[0] ?? null;
}

export function ldapGroupRules() {
  return parseGroupMap(ldapConfig().groupMap, all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems"), SYSTEM_ROLES.map((r) => r.id), unitRefs());
}

type Local = User & { password_hash: string; failed_logins: number; locked_until: string | null; ldap_dn: string | null };
const GENERIC = "Invalid username or password.";

/** Count a failed directory sign-in toward the same lockout as a password sign-in (AC-7). */
function failed(u: Local | undefined) {
  if (!u) return;
  const n = u.failed_logins + 1, lock = n >= 5;
  run("UPDATE users SET failed_logins = ?, locked_until = ?, failed_since_success = failed_since_success + 1, last_failed_at = ? WHERE id = ?",
    lock ? 0 : n, lock ? new Date(Date.now() + 15 * 60000).toISOString() : null, new Date().toISOString(), u.id);
}

/**
 * The sign-in form's check, with the directory when it is on. Local accounts (and every account while it is off) go to
 * the app's own password check; linked accounts, and new people when the directory may create accounts, go to the
 * directory. Errors that would tell a stranger whether a username exists stay generic.
 */
export async function passwordSignIn(username: string, password: string): Promise<{ user?: User; error?: string; via?: "password" | "ldap" }> {
  const cfg = ldapConfig();
  const local = await q.get<Local>("SELECT * FROM users WHERE lower(username) = lower(?)", username);
  const route = signInRoute(local, { enabled: ldapReady(), provision: cfg.provision, link: cfg.link });
  if (route !== "ldap") { const r = login(username, password); return { ...r, via: "password" }; }
  if (local?.locked_until && local.locked_until > new Date().toISOString()) {
    // Counted for the next sign-in's notice (AC-9), as a password sign-in does, but the lock itself stays: failed() would
    // start a new count from the reset one and lift it.
    await q.run("UPDATE users SET failed_since_success = failed_since_success + 1, last_failed_at = ? WHERE id = ?", new Date().toISOString(), local.id);
    return { error: "Account locked after 5 failed attempts. Try again later or ask an administrator." };
  }
  if (!password) return { error: GENERIC };
  let conn: Conn | null = null;
  try {
    conn = await Conn.open();
    const entry = await findUser(conn, username);
    if (!entry) { failed(local); return { error: GENERIC }; }
    if (!(await conn.bind(entry.dn, password))) { failed(local); return { error: GENERIC }; }
    // Checked after the password, so only the entry's own holder learns that the account is linked elsewhere.
    if (local?.ldap_dn && local.ldap_dn.toLowerCase() !== entry.dn.toLowerCase()) {
      // The name now points at a different directory entry than the one this account was linked to: a reused login name.
      audit(local, "Directory sign-in refused", { details: { reason: "login name now belongs to a different directory entry", linked: local.ldap_dn, found: entry.dn } });
      return { error: "Your directory entry has changed. Ask an administrator to re-link your account." };
    }
    const p = entryProfile(entry);
    if (p.disabled) return { error: "This account is disabled in the directory." };
    const rules = ldapGroupRules();
    const desired = rules.rules.length ? desiredAccess(p.groups, rules.rules) : null;
    if (cfg.requireGroup && desired && !desired.matched) return { error: "None of your directory groups grants access to RAMP. Ask an administrator." };
    let user: Local | undefined = local;
    if (!user) {
      if (!usernameOk(username)) return { error: `Cannot make an account named ${username}. Ask an administrator to create it.` };
      if (p.email && await q.get("SELECT 1 AS x FROM users WHERE lower(email) = lower(?)", p.email)) return { error: "An account with your email address already exists. Ask an administrator to link it." };
      const id = (await q.get<{ id: number }>("INSERT INTO users(username, display_name, email, password_hash, ldap_dn) VALUES (?,?,?,?,?) RETURNING id",
        username, (p.displayName || username).slice(0, 200), p.email, hashPassword(randomToken(32)), entry.dn))!.id;
      user = (await q.get<Local>("SELECT * FROM users WHERE id = ?", id))!;
      audit(user, "Account created from the directory", { details: { dn: entry.dn } });
    } else {
      if (!user.active) return { error: "This account is disabled." };
      const linking = !user.ldap_dn;
      // A login name alone doesn't say the directory entry and the RAMP account are the same person: the first link also
      // needs the account's email to match the entry's. Without that, whoever holds the name in the directory would take
      // over the account and its roles.
      if (linking && !(user.email && p.email && user.email.trim().toLowerCase() === p.email.toLowerCase())) {
        audit(user, "Directory sign-in refused", { details: { reason: "email does not match the directory entry, so the account was not linked", dn: entry.dn } });
        return { error: "Your RAMP account's email doesn't match your directory entry, so it can't be linked. Ask an administrator." };
      }
      await q.run("UPDATE users SET ldap_dn = ?, display_name = CASE WHEN ? <> '' THEN ? ELSE display_name END, email = COALESCE(?, email), failed_logins = 0, locked_until = NULL WHERE id = ?",
        entry.dn, p.displayName, p.displayName.slice(0, 200), p.email, user.id);
      if (linking) audit(user, "Account linked to the directory", { details: { dn: entry.dn } });
    }
    if (desired) applyGroupAccess(user, desired, "ldap");
    return { user: (await q.get<User>("SELECT * FROM users WHERE id = ?", user.id))!, via: "ldap" };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    audit(local ?? null, "Directory sign-in failed", { details: { username: username.slice(0, 64), error: why.slice(0, 300) } });
    return { error: local?.ldap_dn || !local ? "The directory could not check your sign-in. Try again, or ask an administrator." : GENERIC };
  } finally { conn?.close(); }
}

/** For the settings page: connect, bind as the service account and count what a search under the base DN returns. */
export async function testLdap(probe = "") {
  const conn = await Conn.open();
  try {
    const c = ldapConfig();
    if (!(await conn.bind(c.bindDn, process.env.RMF_LDAP_BIND_PASSWORD ?? ""))) throw new Error("The directory refused the service account's password (RMF_LDAP_BIND_PASSWORD).");
    if (!probe) return { found: null as string | null };
    const e = await conn.search(c.baseDn, userFilter(c.userAttr, probe), ENTRY_ATTRS);
    return { found: e.length === 1 ? e[0].dn : e.length ? `${e.length} entries (ambiguous)` : "no entry" };
  } finally { conn.close(); }
}

/**
 * Account sync (AC-2): check each linked account against the directory, disabling those whose entry is gone or disabled
 * there. Sessions end with the account's disabling, as everywhere else. Accounts are never re-enabled here: an
 * administrator decides that.
 */
export async function syncLinkedAccounts(by: User | null) {
  const c = ldapConfig();
  if (!ldapReady()) throw new Error("Directory sign-in is not set up.");
  const linked = await q.all<{ id: number; username: string; ldap_dn: string; active: number }>("SELECT id, username, ldap_dn, active FROM users WHERE ldap_dn IS NOT NULL AND active = 1");
  const conn = await Conn.open();
  const disabled: string[] = [];
  try {
    if (!(await conn.bind(c.bindDn, process.env.RMF_LDAP_BIND_PASSWORD ?? ""))) throw new Error("The directory refused the service account's password (RMF_LDAP_BIND_PASSWORD).");
    for (const u of linked) {
      const found = await conn.search(c.baseDn, userFilter(c.userAttr, u.username), ENTRY_ATTRS);
      const same = found.find((e) => e.dn.toLowerCase() === u.ldap_dn.toLowerCase());
      const why = !same ? "no longer in the directory" : entryProfile(same).disabled ? "disabled in the directory" : null;
      if (!why) continue;
      const lastAdmin = (await q.get<{ is_admin: number }>("SELECT is_admin FROM users WHERE id = ?", u.id))?.is_admin && !(await q.get("SELECT 1 AS x FROM users WHERE is_admin = 1 AND active = 1 AND id <> ?", u.id));
      if (lastAdmin) { disabled.push(`${u.username} (${why}; kept: the only active administrator)`); continue; }
      await q.run("UPDATE users SET active = 0, disabled_reason = ? WHERE id = ?", `Directory: ${why}`, u.id);
      await q.run("DELETE FROM sessions WHERE user_id = ?", u.id);
      disabled.push(`${u.username} (${why})`);
    }
  } finally { conn.close(); }
  audit(by, "Checked directory-linked accounts", { details: { checked: linked.length, disabled } });
  return { checked: linked.length, disabled };
}

/** Once a day while directory sign-in is on, the same check as "Check linked accounts now", by the system (no user). */
async function syncTick() {
  try {
    if (!ldapReady()) return;
    const last = getSetting("ldap_last_sync");
    if (last && Date.now() - Date.parse(last) < 23 * 3600_000) return;
    setSetting("ldap_last_sync", new Date().toISOString());
    await syncLinkedAccounts(null);
  } catch (e) {
    console.error("[ldap-sync]", e instanceof Error ? e.message : e);
    audit(null, "Checked directory-linked accounts", { details: { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) } });
  }
}
type G = typeof globalThis & { __rmfLdapSyncTimer?: NodeJS.Timeout };
export function ensureLdapSync() {
  const g = globalThis as G;
  if (g.__rmfLdapSyncTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfLdapSyncTimer = setInterval(() => void syncTick(), 60 * 60_000);
  g.__rmfLdapSyncTimer.unref?.();
  setTimeout(() => void syncTick(), 5 * 60_000).unref?.();
}
