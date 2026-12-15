// Microsoft Entra ID accounts (Microsoft Graph v1.0, GET /users with $select). Pure. Built from Microsoft Learn: the
// user resource (accountEnabled, userType Member or Guest, createdDateTime, onPremisesSyncEnabled ... all needing
// $select), signInActivity (lastSignInDateTime, lastNonInteractiveSignInDateTime, lastSuccessfulSignInDateTime;
// Entra ID P1 or P2 and AuditLog.Read.All; not returned for a user who never signed in or last signed in before
// April 2020), page sizes (999, or 500 with signInActivity). Not run against a live tenant.

import { isObjectLike, asRecord, dig, arrayOrNull } from "./guards-core.ts";
import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

export const ENTRA_SELECT = ["id", "userPrincipalName", "displayName", "accountEnabled", "userType", "createdDateTime", "onPremisesSyncEnabled", "onPremisesSamAccountName", "onPremisesDomainName", "externalUserState"];

export function entraUsers(d: unknown): Record<string, unknown>[] {
  const list = Array.isArray(d) ? d : arrayOrNull(dig(d, "value"));
  if (!list) throw new Error("Expecting a Microsoft Graph users response ({ \"value\": [...] }) or a JSON array of users.");
  return list.filter(isObjectLike);
}

/** The latest sign-in Microsoft recorded: successful when known, else the latest attempt (interactive or not). */
export function lastSignIn(v: unknown): string | null {
  if (!v) return null;
  const a = asRecord(v);
  const t = [iso(a.lastSuccessfulSignInDateTime), iso(a.lastSignInDateTime), iso(a.lastNonInteractiveSignInDateTime)].filter((x): x is string => !!x).sort();
  return iso(a.lastSuccessfulSignInDateTime) ?? t.pop() ?? null;
}

/**
 * Accounts as identities, and, when sign-in activity was read, an "inactive account" check on each enabled account:
 * open when its latest sign-in (or, with none recorded, its creation) is older than \`days\`, closed otherwise.
 * The check and its threshold are RAMP's, for account reviews (for example AC-2(3)); Microsoft only reports the dates.
 * Disabled accounts are inventoried without the check.
 */
export function fromEntraUsers(list: Record<string, unknown>[], label: string, opts: { days: number; signIns: boolean; now?: Date }): Batch {
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const ids: IdentityObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, disabled = 0, guests = 0, noActivity = 0;
  for (const u of list) {
    const id = s(u.id), upn = s(u.userPrincipalName);
    if (!id || !upn) { skipped++; continue; }
    const ref = upn.toLowerCase(), account = (s(u.onPremisesSamAccountName) ?? upn.split("@")[0] ?? "").toLowerCase();
    ids.push({ ref, account, domain: (s(u.onPremisesDomainName) ?? upn.split("@")[1] ?? "").toLowerCase() || null, upn });
    if (u.userType === "Guest") guests++;
    if (u.accountEnabled === false) { disabled++; continue; }
    if (!opts.signIns) continue;
    const last = lastSignIn(u.signInActivity), created = iso(u.createdDateTime);
    if (!last) noActivity++;
    const basis = last ?? created;
    if (!basis) continue;
    const inactive = basis < cut;
    obs.push(emptyObs({
      type: "configuration", identityRef: ref, sourceId: `${id}|inactive`, title: `Inactive account: ${upn}`,
      description: [last ? `Latest sign-in ${last.slice(0, 10)}.` : `No sign-in recorded by Microsoft (created ${created?.slice(0, 10) ?? "?"}).`, `RAMP's check: no sign-in in ${opts.days} days.`,
        u.userType ? `Type: ${u.userType}.` : "", u.onPremisesSyncEnabled ? "Synced from on-premises Active Directory." : "", s(u.externalUserState) ? `Invitation: ${u.externalUserState}.` : ""].filter(Boolean).join(" "),
      severityOrig: null, severity: inactive ? (u.userType === "Guest" ? "medium" : "low") : "info",
      statusOrig: inactive ? `inactive over ${opts.days} days` : "active", open: inactive, detectedAt: now.toISOString(), observedAt: now.toISOString(), firstSeen: created, lastSeen: last,
      confidence: last ? "high" : "medium",
      raw: { user_id: id, display_name: s(u.displayName), user_type: s(u.userType), created, last_sign_in: last, synced: u.onPremisesSyncEnabled ?? null, invitation: s(u.externalUserState) },
    }));
  }
  if (skipped) warn.push(`${skipped} account(s) without an id or user principal name were skipped.`);
  if (disabled) warn.push(`${disabled} disabled account(s) inventoried without the inactivity check.`);
  if (opts.signIns && noActivity) warn.push(`${noActivity} enabled account(s) have no sign-in recorded by Microsoft (never signed in, or not since April 2020); they are judged by their creation date.`);
  if (!opts.signIns) warn.push("Sign-in activity wasn't read (it needs Entra ID P1 or P2 and AuditLog.Read.All), so accounts are inventoried without the inactivity check.");
  if (guests) warn.push(`${guests} guest account(s); inactive guests are rated medium, inactive members low (RAMP's rating).`);
  return { assets: [], identities: ids, obs, coverage: [], warnings: warn, sourceLabel: label };
}
