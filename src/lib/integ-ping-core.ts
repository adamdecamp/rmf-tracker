// PingOne accounts (Platform API, GET /v1/environments/{envID}/users). Pure. Built from Ping Identity's developer
// documentation (developer.pingidentity.com/pingone-api): the list response (_links, _embedded.users, count, size;
// limit 1 to 200), the user object (id, username, email, enabled, createdAt, updatedAt, lastSignOn.at / remoteIp,
// lifecycle.status, account.status, account.canAuthenticate), and the regional API domains api.pingone.{com, ca, eu,
// com.au, sg, asia}. Paging follows Ping's "Paging and ordering collections": when more pages are available the
// response includes a `next` link in _links, carrying a cursor, for operations that support paging (the users page's
// own example shows only self, so a shortfall against the reported count is still warned about). Not run against a
// live environment.

import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

/** Ping's documented regions and their top-level domains. */
export const PING_REGIONS: Record<string, string> = { NA: "com", CA: "ca", EU: "eu", AU: "com.au", SG: "sg", AP: "asia" };

/** One page of a users list: the users, the next-page link if Ping gave one, and the total count it reported. */
export function pingUsersPage(d: unknown): { users: Record<string, any>[]; next: string | null; count: number | null } {
  const o = d as any;
  if (!o || typeof o !== "object" || Array.isArray(o) || !Array.isArray(o._embedded?.users)) throw new Error("Expecting a PingOne users list (_embedded.users), as GET /v1/environments/{envID}/users returns.");
  const count = Number(o.count);
  return { users: o._embedded.users.filter((u: unknown) => !!u && typeof u === "object"), next: s(o._links?.next?.href), count: Number.isFinite(count) ? count : null };
}

/**
 * Accounts as identities; for enabled accounts, RAMP's inactivity check: open when the last sign-on (or, with none, the
 * creation) is older than `days`. Disabled accounts are inventoried without the check.
 */
export function fromPingUsers(list: Record<string, any>[], label: string, opts: { days: number; now?: Date; reportedCount?: number | null }): Batch {
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const ids: IdentityObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, disabled = 0, never = 0, locked = 0;
  for (const u of list) {
    const id = s(u.id), login = s(u.username) ?? s(u.email);
    if (!id || !login) { skipped++; continue; }
    const ref = login.toLowerCase(), at = ref.indexOf("@");
    ids.push({ ref, account: at > 0 ? ref.slice(0, at) : ref, domain: at > 0 ? ref.slice(at + 1) : null, upn: at > 0 ? login : null });
    if (u.enabled === false) { disabled++; continue; }
    const last = iso(u.lastSignOn?.at), created = iso(u.createdAt), basis = last ?? created;
    if (!last) never++;
    const acct = s(u.account?.status);
    if (acct && acct !== "OK") locked++;
    if (!basis) continue;
    const inactive = basis < cut;
    obs.push(emptyObs({
      type: "configuration", identityRef: ref, sourceId: `${id}|inactive`, title: `Inactive account: ${login}`,
      description: [last ? `Last sign-on ${last.slice(0, 10)}.` : `No sign-on recorded (created ${created?.slice(0, 10) ?? "?"}).`, acct ? `PingOne account status ${acct}.` : "", `RAMP's check: no sign-on in ${opts.days} days.`].filter(Boolean).join(" "),
      severityOrig: null, severity: inactive ? "low" : "info", statusOrig: inactive ? `inactive over ${opts.days} days` : "active", open: inactive,
      detectedAt: now.toISOString(), observedAt: now.toISOString(), firstSeen: created, lastSeen: last, confidence: last ? "high" : "medium",
      raw: { user_id: id, email: s(u.email), created, updated: iso(u.updatedAt), last_sign_on: last, last_sign_on_ip: s(u.lastSignOn?.remoteIp), account_status: acct, can_authenticate: typeof u.account?.canAuthenticate === "boolean" ? u.account.canAuthenticate : null, lifecycle_status: s(u.lifecycle?.status), mfa_enabled: typeof u.mfaEnabled === "boolean" ? u.mfaEnabled : null },
    }));
  }
  if (skipped) warn.push(`${skipped} user(s) without an id or username were skipped.`);
  if (disabled) warn.push(`${disabled} disabled account(s) inventoried without the inactivity check.`);
  if (never) warn.push(`${never} enabled account(s) have no sign-on recorded; they are judged by their creation date.`);
  if (locked) warn.push(`${locked} enabled account(s) have a PingOne account status other than OK; it is shown on each finding.`);
  if (opts.reportedCount != null && opts.reportedCount > list.length) warn.push(`PingOne reported ${opts.reportedCount} users but ${list.length} were read: the account inventory is incomplete.`);
  return { assets: [], identities: ids, obs, coverage: [], warnings: warn, sourceLabel: label };
}
