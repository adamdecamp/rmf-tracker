// CyberArk Privileged Access Manager - Self-Hosted privileged accounts (PVWA REST API, GET /PasswordVault/API/Accounts).
// Pure. Built from CyberArk's documentation (docs.cyberark.com, PAM - Self-Hosted, REST APIs): Logon (2nd gen,
// POST /API/auth/{Cyberark|Windows|LDAP|RADIUS}/Logon/ returning the session token, 20 minutes by default), Logoff
// (POST /API/Auth/Logoff/), and Get accounts (offset, limit up to 1000; value, count, nextLink; id, name, address,
// userName, platformId, safeName, secretType, secretManagement {automaticManagementEnabled, manualManagementReason,
// status inProcess / Success / Failure, lastModifiedTime, lastReconciledTime, lastVerifiedTime}, createdTime,
// deletionTime). The documented response also carries the secret itself: it is dropped here and never stored. Not run
// against a live Vault.

import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";
import { isObjectLike, isRecord, asRecord } from "./guards-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
/** CyberArk documents these as date-times; its example shows numbers, read as epoch seconds (or milliseconds when that large). */
const when = (v: unknown) => {
  if (typeof v === "number" && v > 0) return new Date(v < 1e11 ? v * 1000 : v).toISOString();
  if (typeof v === "string" && v.trim()) { const n = Number(v); if (Number.isFinite(n) && n > 0) return new Date(n < 1e11 ? n * 1000 : n).toISOString(); const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); }
  return null;
};

export function cyberarkAccountsPage(d: unknown): { accounts: Record<string, unknown>[]; count: number | null; nextLink: string | null } {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !Array.isArray(o.value)) throw new Error("Expecting a CyberArk Get accounts response ({ \"value\": [...] }).");
  const n = Number(o.count);
  // Drop the secret before anything else sees the record.
  const accounts = o.value.filter(isObjectLike).map((a: Record<string, unknown>) => { const { secret: _drop, ...rest } = a; return rest; });
  return { accounts, count: Number.isFinite(n) ? n : null, nextLink: s(o.nextLink) };
}

/**
 * Privileged accounts as identities (user name at the address), and RAMP's check on each: open when the CPM doesn't
 * manage the account's secret (automatic management disabled) or its last management action failed. Deleted accounts
 * awaiting purge are left out.
 */
export function fromCyberarkAccounts(list: Record<string, unknown>[], label: string, opts: { now?: Date; reportedCount?: number | null } = {}): Batch {
  const now = (opts.now ?? new Date()).toISOString();
  const ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, deleted = 0, manual = 0, failed = 0;
  for (const a of list) {
    const id = s(a.id), user = s(a.userName), address = s(a.address);
    if (!id || !user) { skipped++; continue; }
    if (a.deletionTime) { deleted++; continue; }
    const ref = `${address ?? ""}\\${user}`.toLowerCase();
    if (!ids.has(ref)) ids.set(ref, { ref, account: user.toLowerCase(), domain: address?.toLowerCase() ?? null, upn: null });
    const sm = (asRecord(a.secretManagement)) as Record<string, unknown>;
    const isManual = sm.automaticManagementEnabled === false, status = s(sm.status), isFailed = /^failure$/i.test(status ?? "");
    if (isManual) manual++; if (isFailed) failed++;
    const open = isManual || isFailed;
    obs.push(emptyObs({
      type: "configuration", identityRef: ref, sourceId: `${id}|secret-management`, title: `Privileged account secret management: ${user}${address ? ` on ${address}` : ""}`,
      description: [
        isManual ? `Automatic management by the CPM is disabled${s(sm.manualManagementReason) ? ` (reason: ${sm.manualManagementReason})` : ""}.` : "Managed automatically by the CPM.",
        isFailed ? "The last management action failed." : status ? `Management status ${status}.` : "",
        when(sm.lastVerifiedTime) ? `Last verified ${when(sm.lastVerifiedTime)!.slice(0, 10)}.` : "", when(sm.lastReconciledTime) ? `Last reconciled ${when(sm.lastReconciledTime)!.slice(0, 10)}.` : "",
        `Safe ${s(a.safeName) ?? "?"}, platform ${s(a.platformId) ?? "?"}.`, "RAMP's check: privileged account secrets are managed by the CPM and its last action succeeded.",
      ].filter(Boolean).join(" "),
      severity: open ? "medium" : "info", statusOrig: [isManual ? "automatic management disabled" : "", status ? `status ${status}` : ""].filter(Boolean).join(", ") || null, open,
      detectedAt: now, observedAt: now, firstSeen: when(a.createdTime), lastSeen: when(sm.lastModifiedTime),
      raw: { account_id: id, name: s(a.name), user, address, safe: s(a.safeName), platform: s(a.platformId), secret_type: s(a.secretType), automatic_management: sm.automaticManagementEnabled ?? null,
        manual_reason: s(sm.manualManagementReason), status, last_modified: when(sm.lastModifiedTime), last_reconciled: when(sm.lastReconciledTime), last_verified: when(sm.lastVerifiedTime) },
    }));
  }
  if (skipped) warn.push(`${skipped} account(s) without an id or user name were skipped.`);
  if (deleted) warn.push(`${deleted} deleted account(s) awaiting purge were left out.`);
  if (manual) warn.push(`${manual} account(s) with automatic CPM management disabled.`);
  if (failed) warn.push(`${failed} account(s) whose last CPM action failed.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for a privileged account whose secret isn't managed, or whose management failed.");
  if (opts.reportedCount != null && opts.reportedCount > list.length) warn.push(`CyberArk reported ${opts.reportedCount} accounts but ${list.length} were read: the review is incomplete (check MaxDisplayedRecords in the PVWA configuration).`);
  return { assets: [], identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}
