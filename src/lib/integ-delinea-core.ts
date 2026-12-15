// Delinea Secret Server secrets (REST API, GET /api/v2/secrets). Pure. Built from the OpenAPI document Delinea
// publishes (updates.thycotic.net/secretserver/restapiguide, version 11.4.0): POST /oauth2/token with grant_type
// password (Bearer token, expires_in seconds), Search Secrets (skip, take, filter.includeInactive,
// filter.permissionRequired) returning PagingOfSecretSummary (records, hasNext, nextSkip, total), and SecretSummary
// (id, name, folderPath, secretTemplateName, active, autoChangeEnabled, isOutOfSync, outOfSyncReason,
// lastHeartBeatStatus, lastPasswordChangeAttempt, daysUntilExpiration, checkedOut, createDate). A secret summary
// carries no secret values. Not run against a live server.

import { emptyObs, type Batch, type Obs } from "./integ-core.ts";
import { isObjectLike, isRecord } from "./guards-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

export function delineaSecretsPage(d: unknown): { records: Record<string, unknown>[]; hasNext: boolean; nextSkip: number | null; total: number | null } {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !Array.isArray(o.records)) throw new Error("Expecting a Secret Server Search Secrets response ({ \"records\": [...] }).");
  const n = (v: unknown) => { const x = Number(v); return v == null || !Number.isFinite(x) ? null : x; };
  return { records: o.records.filter(isObjectLike), hasNext: o.hasNext === true, nextSkip: n(o.nextSkip), total: n(o.total) };
}

/** Heartbeat statuses (Delinea's enum) that mean the stored credential couldn't be confirmed against its target. */
const HB_BAD = new Set(["Failed", "UnableToConnect", "UnknownError", "IncompatibleHost", "AccountLockedOut", "DnsMismatch", "UnableToValidateServerPublicKey", "ArgumentError", "AccessDenied", "PrivilegedAccountRequired"]);

/**
 * One finding per active secret, RAMP's check: open when Secret Server marks it out of sync (heartbeat or the last
 * automatic password change failed), its last heartbeat reported a failure, its password has expired, or, when asked,
 * automatic password changing is off. Inactive secrets are left out.
 */
export function fromDelineaSecrets(list: Record<string, unknown>[], label: string, opts: { now?: Date; flagManual?: boolean; reportedTotal?: number | null } = {}): Batch {
  const now = (opts.now ?? new Date()).toISOString();
  const obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, inactive = 0, outOfSync = 0, expired = 0, manual = 0;
  for (const x of list) {
    const id = s(x.id), name = s(x.name);
    if (!id || !name) { skipped++; continue; }
    if (x.active === false) { inactive++; continue; }
    const hb = s(x.lastHeartBeatStatus), days = typeof x.daysUntilExpiration === "number" ? x.daysUntilExpiration : null;
    const reasons: string[] = [];
    if (x.isOutOfSync === true) { outOfSync++; reasons.push(`out of sync${s(x.outOfSyncReason) ? `: ${x.outOfSyncReason}` : ""}`); }
    if (hb && HB_BAD.has(hb)) reasons.push(`last heartbeat ${hb}`);
    if (days != null && days < 0) { expired++; reasons.push(`password expired ${-days} day(s) ago`); }
    if (x.autoChangeEnabled === false) { manual++; if (opts.flagManual) reasons.push("automatic password changing is off"); }
    const open = reasons.length > 0;
    obs.push(emptyObs({
      type: "configuration", sourceId: `delinea:${id}|secret-health`, title: `Secret Server secret health: ${name}`,
      description: [open ? `${reasons.join("; ")}.` : "In sync.", `Folder ${s(x.folderPath) ?? "?"}, template ${s(x.secretTemplateName) ?? "?"}.`, x.autoChangeEnabled === true ? "Automatic password changing on." : x.autoChangeEnabled === false ? "Automatic password changing off." : "",
        iso(x.lastPasswordChangeAttempt) ? `Last password change attempt ${iso(x.lastPasswordChangeAttempt)!.slice(0, 10)}.` : "", "RAMP's check: stored privileged credentials stay in sync with their targets and unexpired."].filter(Boolean).join(" "),
      severity: open ? "medium" : "info", statusOrig: reasons.join("; ") || (hb ? `heartbeat ${hb}` : "in sync"), open,
      detectedAt: now, observedAt: now, firstSeen: iso(x.createDate), lastSeen: iso(x.lastPasswordChangeAttempt),
      raw: { secret_id: Number(id), name, folder: s(x.folderPath), template: s(x.secretTemplateName), heartbeat: hb, out_of_sync: x.isOutOfSync === true, out_of_sync_reason: s(x.outOfSyncReason), auto_change: x.autoChangeEnabled ?? null, days_until_expiration: days, checked_out: x.checkedOut ?? null },
    }));
  }
  if (skipped) warn.push(`${skipped} secret(s) without an id or name were skipped.`);
  if (inactive) warn.push(`${inactive} inactive secret(s) left out.`);
  if (outOfSync) warn.push(`${outOfSync} secret(s) Secret Server marks out of sync.`);
  if (expired) warn.push(`${expired} secret(s) with an expired password.`);
  if (manual) warn.push(`${manual} secret(s) with automatic password changing off${opts.flagManual ? " (flagged)" : " (noted, not flagged)"}.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for a secret out of sync, failing its heartbeat or expired.");
  if (opts.reportedTotal != null && opts.reportedTotal > list.length) warn.push(`Secret Server reported ${opts.reportedTotal} secrets but ${list.length} were read: the review is incomplete.`);
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
