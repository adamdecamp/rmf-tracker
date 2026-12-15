// BeyondTrust Password Safe managed systems and managed accounts (BeyondInsight Public API v3). Pure. Built from
// BeyondTrust's API reference (docs.beyondtrust.com/bips/reference): Sign in (POST Auth/SignAppin with
// "Authorization: PS-Auth key=...; runas=...; pwd=[...];", a session cookie, 20 minutes idle, Auth/Signout), Get
// Managed Systems (limit, offset; { TotalCount, Data }; ManagedSystemID, SystemName, HostName, DnsName, IPAddress,
// AssetID) and Get Managed Account(s) by Managed System (ManagedAccountID, AccountName, DomainName, UserPrincipalName,
// SAMAccountName, AutoManagementFlag, ChangeState 0 idle / 1 changing / 2 queued, IsChanging, LastChangeDate,
// NextChangeDate, ChangeFrequencyType, ChangeFrequencyDays). The account model carries no credential. Not run against a
// live instance.

import { isObjectLike, dig, arrayOrNull } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, isIp, type Batch, type Obs, type AssetObs, type IdentityObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string" || !v) return null; const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

export function btSystemsPage(d: unknown): { data: Record<string, unknown>[]; total: number | null } {
  const o: unknown = d;
  const list = Array.isArray(o) ? o : arrayOrNull(dig(o, "Data"));
  if (!list) throw new Error("Expecting a Password Safe Get Managed Systems response ({ \"TotalCount\", \"Data\": [...] }).");
  const t = Number(dig(o, "TotalCount"));
  return { data: list.filter(isObjectLike), total: Number.isFinite(t) ? t : null };
}
export function btAccounts(d: unknown): Record<string, unknown>[] {
  if (Array.isArray(d)) return d.filter(isObjectLike);
  if (d && typeof d === "object" && "ManagedAccountID" in (d as object)) return [d as Record<string, unknown>];
  throw new Error("Expecting a Password Safe managed accounts list.");
}

/**
 * Systems backed by an asset are assets (host name, DNS name, IP); every managed account is an identity (account at its
 * domain or system). RAMP's rotation check, one finding per account: open when auto-management is on but the next
 * scheduled change is more than a day overdue and nothing is changing or queued, when the password is older than
 * `maxAgeDays`, or (when asked) when auto-management is off.
 */
export function fromBeyondTrust(systems: Record<string, unknown>[], accounts: Map<string, Record<string, unknown>[]>, label: string, opts: { maxAgeDays: number; flagManual?: boolean; now?: Date }): Batch {
  const now = opts.now ?? new Date(), nowIso = now.toISOString(), dayAgo = new Date(now.getTime() - 86400000).toISOString(), ageCut = new Date(now.getTime() - opts.maxAgeDays * 86400000).toISOString();
  const assets: AssetObs[] = [], ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [];
  let overdue = 0, old = 0, manual = 0;
  for (const sys of systems) {
    const sid = s(sys.ManagedSystemID); if (!sid) continue;
    const sysName = s(sys.SystemName) ?? s(sys.HostName) ?? `system ${sid}`;
    let assetRef: string | null = null;
    if (sys.AssetID != null) {
      assetRef = `bt:${sid}`;
      const fq = normHost(s(sys.DnsName) ?? s(sys.HostName));
      assets.push(emptyAsset({ ref: assetRef, hostname: normHost(s(sys.HostName))?.split(".")[0] ?? fq?.split(".")[0] ?? null, fqdn: fq?.includes(".") ? fq : null, ip: isIp(String(sys.IPAddress ?? "")) ? String(sys.IPAddress) : null }));
    }
    for (const a of accounts.get(sid) ?? []) {
      const aid = s(a.ManagedAccountID), name = s(a.AccountName); if (!aid || !name) continue;
      const dom = s(a.DomainName) ?? sysName, ref = `${dom}\\${name}`.toLowerCase();
      if (!ids.has(ref)) ids.set(ref, { ref, account: name.toLowerCase(), domain: dom.toLowerCase(), upn: s(a.UserPrincipalName) });
      const auto = a.AutoManagementFlag === true, last = iso(a.LastChangeDate), next = iso(a.NextChangeDate), state = typeof a.ChangeState === "number" ? a.ChangeState : null;
      const busy = a.IsChanging === true || state === 1 || state === 2;
      const reasons: string[] = [];
      if (auto && next && next < dayAgo && !busy) { overdue++; reasons.push(`scheduled change overdue since ${next.slice(0, 10)}`); }
      if (opts.maxAgeDays > 0 && (!last || last < ageCut)) { old++; reasons.push(last ? `password last changed ${last.slice(0, 10)}, over ${opts.maxAgeDays} days ago` : "no password change recorded"); }
      if (!auto) { manual++; if (opts.flagManual) reasons.push("auto-management off"); }
      const open = reasons.length > 0;
      obs.push(emptyObs({
        type: "configuration", assetRef, identityRef: ref, sourceId: `bt:${aid}|rotation`, title: `Managed account rotation: ${name} on ${sysName}`,
        description: [open ? `${reasons.join("; ")}.` : "Rotating as scheduled.", auto ? `Auto-managed${s(a.ChangeFrequencyType) ? `, ${a.ChangeFrequencyType}${a.ChangeFrequencyDays ? ` (${a.ChangeFrequencyDays} days)` : ""}` : ""}.` : "Not auto-managed.",
          `RAMP's check: managed passwords rotate on schedule${opts.maxAgeDays > 0 ? ` and are no older than ${opts.maxAgeDays} days` : ""}.`].join(" "),
        severity: open ? "medium" : "info", statusOrig: reasons.join("; ") || (busy ? "changing or queued" : "ok"), open,
        detectedAt: nowIso, observedAt: nowIso, lastSeen: last,
        raw: { managed_account_id: Number(aid), managed_system_id: Number(sid), system: sysName, auto_management: auto, change_state: state, last_change: last, next_change: next, frequency: s(a.ChangeFrequencyType), frequency_days: a.ChangeFrequencyDays ?? null },
      }));
    }
  }
  if (overdue) warn.push(`${overdue} auto-managed account(s) whose scheduled change is more than a day overdue.`);
  if (old) warn.push(`${old} account(s) whose password is older than ${opts.maxAgeDays} days or never changed.`);
  if (manual) warn.push(`${manual} account(s) not auto-managed${opts.flagManual ? " (flagged)" : " (noted, not flagged)"}.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for a managed password not rotating as it should.");
  return { assets, identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}
