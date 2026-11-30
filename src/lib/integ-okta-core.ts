// Okta accounts (Management API, GET /api/v1/users). Pure. Built from Okta's developer documentation: the user object
// (id, status STAGED / PROVISIONED / ACTIVE / RECOVERY / PASSWORD_EXPIRED / LOCKED_OUT / SUSPENDED / DEPROVISIONED,
// created, activated, lastLogin, profile.login ...), DEPROVISIONED users left out of the list by default, pagination
// through the Link header (rel="next" until there is none), and the SSWS API token header. Not run against a live org.

import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

export function oktaUsers(d: unknown): Record<string, any>[] {
  if (!Array.isArray(d)) throw new Error("Expecting a JSON array of Okta users, as GET /api/v1/users returns.");
  return d.filter((o: unknown) => !!o && typeof o === "object");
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
export function fromOktaUsers(list: Record<string, any>[], label: string, opts: { days: number; now?: Date }): Batch {
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const ids: IdentityObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, other = 0, never = 0;
  for (const u of list) {
    const id = s(u.id), login = s(u.profile?.login);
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
      raw: { user_id: id, status, created: iso(u.created), activated: iso(u.activated), last_login: last, password_changed: iso(u.passwordChanged), status_changed: iso(u.statusChanged), email: s(u.profile?.email) },
    }));
  }
  if (skipped) warn.push(`${skipped} user(s) without an id or login were skipped.`);
  if (other) warn.push(`${other} account(s) staged, provisioned but not activated, or suspended: inventoried without the inactivity check.`);
  if (never) warn.push(`${never} account(s) in use have no login recorded; they are judged by when they were activated or created.`);
  return { assets: [], identities: ids, obs, coverage: [], warnings: warn, sourceLabel: label };
}
