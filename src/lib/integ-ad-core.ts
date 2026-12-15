// Active Directory accounts from a CSV export (for example Get-ADUser with -Properties, then Export-Csv). Pure. Columns
// are the LDAP display names Microsoft documents: sAMAccountName, userPrincipalName, userAccountControl (flags,
// cumulative; ACCOUNTDISABLE 0x0002, DONT_EXPIRE_PASSWD 0x10000), lastLogonTimestamp (100-nanosecond intervals since
// 1 January 1601 UTC; updated at logon only when older than msDS-LogonTimeSyncInterval, so it can lag the true last
// logon), whenCreated, and optionally distinguishedName. A column named Enabled (True / False) is read when present.

import { parseCsv } from "./table-core.ts";
import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";

export const UF_ACCOUNTDISABLE = 0x0002, UF_DONT_EXPIRE_PASSWD = 0x10000;
const FILETIME_EPOCH_MS = 11644473600000; // 1601-01-01 to 1970-01-01

/** A lastLogonTimestamp (FILETIME) or a date string, as ISO; null for 0, empty or never. */
export function adTime(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t || t === "0" || /^9223372036854775807$/.test(t)) return null;
  if (/^\d{15,19}$/.test(t)) { const ms = Number(BigInt(t) / 10000n) - FILETIME_EPOCH_MS; return ms > 0 ? new Date(ms).toISOString() : null; }
  const d = Date.parse(t);
  return Number.isNaN(d) ? null : new Date(d).toISOString();
}

/** The domain from a distinguished name's DC= parts, or a UPN's suffix. */
const domainOf = (dn: string, upn: string) => {
  const dcs = [...dn.matchAll(/DC=([^,]+)/gi)].map((m) => m[1]);
  return (dcs.length ? dcs.join(".") : upn.split("@")[1] ?? "").toLowerCase() || null;
};

/**
 * Accounts as identities, and RAMP's inactivity check on enabled accounts: open when the last logon (or, with none, the
 * creation) is older than the given number of days. Disabled accounts are inventoried only. Passwords set never to expire are noted.
 */
export function fromAdUsers(text: string, label: string, opts: { days: number; now?: Date }): Batch {
  const rows = parseCsv(text.replace(/^﻿/, "")).filter((r) => r.some((c) => c.trim()));
  const h = rows.findIndex((r) => r.some((c) => /^samaccountname$/i.test(c.trim())));
  if (h < 0) throw new Error("No sAMAccountName column. Export with the LDAP names, e.g. Get-ADUser -Filter * -Properties userAccountControl,lastLogonTimestamp,whenCreated,userPrincipalName | Select-Object sAMAccountName,userPrincipalName,userAccountControl,lastLogonTimestamp,whenCreated,distinguishedName | Export-Csv users.csv -NoTypeInformation");
  const col = (n: string) => (rows[h] ?? []).findIndex((c) => c.trim().toLowerCase() === n.toLowerCase());
  const c = { sam: col("sAMAccountName"), upn: col("userPrincipalName"), uac: col("userAccountControl"), llt: col("lastLogonTimestamp"), created: col("whenCreated"), dn: col("distinguishedName"), enabled: col("Enabled") };
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const ids: IdentityObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let disabled = 0, never = 0, noExpiry = 0;
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  for (const r of rows.slice(h + 1)) {
    const sam = get(r, c.sam); if (!sam) continue;
    const upn = get(r, c.upn) || null, dom = domainOf(get(r, c.dn), upn ?? "");
    const ref = `${dom ?? ""}\\${sam}`.toLowerCase();
    ids.push({ ref, account: sam.toLowerCase(), domain: dom, upn });
    const uac = Number(get(r, c.uac)), en = get(r, c.enabled).toLowerCase();
    const isDisabled = Number.isFinite(uac) && get(r, c.uac) !== "" ? (uac & UF_ACCOUNTDISABLE) !== 0 : en === "false";
    if (isDisabled) { disabled++; continue; }
    const last = adTime(get(r, c.llt)), created = adTime(get(r, c.created)), basis = last ?? created;
    if (!last) never++;
    const noExp = Number.isFinite(uac) && (uac & UF_DONT_EXPIRE_PASSWD) !== 0; if (noExp) noExpiry++;
    if (!basis) continue;
    const inactive = basis < cut;
    obs.push(emptyObs({
      type: "configuration", identityRef: ref, sourceId: `${ref}|inactive`, title: `Inactive account: ${dom ? `${dom}\\` : ""}${sam}`,
      description: [last ? `Last logon ${last.slice(0, 10)} (lastLogonTimestamp, which can lag the true last logon).` : `No logon recorded (created ${created?.slice(0, 10) ?? "?"}).`, `RAMP's check: no logon in ${opts.days} days.`, noExp ? "Password set never to expire." : ""].filter(Boolean).join(" "),
      severityOrig: null, severity: inactive ? "low" : "info", statusOrig: inactive ? `inactive over ${opts.days} days` : "active", open: inactive,
      detectedAt: now.toISOString(), observedAt: now.toISOString(), firstSeen: created, lastSeen: last, confidence: last ? "high" : "medium",
      raw: { sam, upn, domain: dom, user_account_control: Number.isFinite(uac) ? uac : null, last_logon: last, created, password_never_expires: noExp || null },
    }));
  }
  if (!ids.length) throw new Error("No account rows below the header.");
  if (disabled) warn.push(`${disabled} disabled account(s) inventoried without the inactivity check.`);
  if (never) warn.push(`${never} enabled account(s) have no lastLogonTimestamp; they are judged by their creation date.`);
  if (noExpiry) warn.push(`${noExpiry} enabled account(s) have passwords set never to expire (DONT_EXPIRE_PASSWD).`);
  if (c.llt < 0) warn.push("No lastLogonTimestamp column: every enabled account is judged by its creation date. Export it with -Properties lastLogonTimestamp.");
  return { assets: [], identities: ids, obs, coverage: [], warnings: warn, sourceLabel: label };
}
