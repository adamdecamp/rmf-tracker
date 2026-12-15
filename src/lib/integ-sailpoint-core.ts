// SailPoint Identity Security Cloud accounts (v3, GET /v3/accounts). Pure. Built from SailPoint's published OpenAPI
// specification (github.com/sailpoint-oss/api-specs, idn/v3: paths/accounts.yaml, schemas/Account.yaml,
// BaseCommonDto.yaml, PublicIdentity.yaml) and developer documentation: the account (id, name, created, modified,
// sourceId, sourceName, nativeIdentity, identityId, identity, identityState ACTIVE / INACTIVE_SHORT_TERM /
// INACTIVE_LONG_TERM, cloudLifecycleState, disabled, locked, uncorrelated, manuallyCorrelated, systemAccount, isMachine,
// authoritative, hasEntitlements), limit up to 250 with offset, and count=true giving X-Total-Count. Not run against a
// live tenant.

import { isObjectLike, dig } from "./guards-core.ts";
import { emptyObs, type Batch, type Obs, type IdentityObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };

export function sailpointAccounts(d: unknown): Record<string, unknown>[] {
  if (!Array.isArray(d)) throw new Error("Expecting a JSON array of SailPoint accounts, as GET /v3/accounts returns.");
  return d.filter(isObjectLike);
}

/**
 * Accounts on connected sources as identities (domain = the source), and RAMP's account review on each source account
 * (SailPoint's own system accounts are left out): open when an enabled account is uncorrelated (no owning identity), or
 * is correlated to an identity SailPoint marks inactive (a leaver whose access remains). Disabled accounts are closed.
 */
export function fromSailpointAccounts(list: Record<string, unknown>[], label: string, opts: { now?: Date; reportedCount?: number | null } = {}): Batch {
  const now = (opts.now ?? new Date()).toISOString();
  const ids: IdentityObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, system = 0, orphans = 0, leavers = 0, machines = 0;
  for (const a of list) {
    const id = s(a.id), name = s(a.name) ?? s(a.nativeIdentity), source = s(a.sourceName) ?? s(a.sourceId);
    if (!id || !name || !source) { skipped++; continue; }
    if (a.systemAccount === true) { system++; continue; }
    const ref = `${source}\\${name}`.toLowerCase();
    ids.push({ ref, account: name.toLowerCase(), domain: source.toLowerCase(), upn: null });
    const enabled = a.disabled !== true, state = s(a.identityState) ?? s(dig(a.identity, "identityState"));
    const orphan = enabled && a.uncorrelated === true, leaver = enabled && a.uncorrelated !== true && !!state && /^INACTIVE/.test(state);
    if (orphan) orphans++; if (leaver) leavers++; if (orphan && a.isMachine === true) machines++;
    const owner = s(dig(a.identity, "name")) ?? s(a.identityId);
    obs.push(emptyObs({
      type: "configuration", identityRef: ref, sourceId: `${id}|account-review`, title: `Account review: ${source} \\ ${name}`,
      description: [
        orphan ? "Enabled and uncorrelated: no identity owns this account (orphaned)." : leaver ? `Enabled, but its identity${owner ? ` ${owner}` : ""} is ${state} in SailPoint.` : a.disabled === true ? "Disabled." : `Correlated to ${owner ?? "an identity"}${state ? ` (${state})` : ""}.`,
        a.isMachine === true ? "SailPoint classifies it as a machine account." : "", a.locked === true ? "Locked." : "", a.hasEntitlements === true ? "Has entitlements." : "",
        "RAMP's check: enabled accounts need an owning, active identity.",
      ].filter(Boolean).join(" "),
      severityOrig: null, severity: orphan || leaver ? "medium" : "info", statusOrig: orphan ? "uncorrelated" : leaver ? `identity ${state}` : a.disabled === true ? "disabled" : "correlated", open: orphan || leaver,
      detectedAt: now, observedAt: now, firstSeen: iso(a.created), lastSeen: iso(a.modified), reviewNeeded: orphan && a.isMachine === true,
      raw: { account_id: id, source_id: s(a.sourceId), source: s(a.sourceName), native_identity: s(a.nativeIdentity), identity_id: s(a.identityId), identity: owner, identity_state: state, lifecycle_state: s(a.cloudLifecycleState),
        disabled: a.disabled === true, locked: a.locked === true, uncorrelated: a.uncorrelated === true, manually_correlated: a.manuallyCorrelated === true, machine: a.isMachine === true, authoritative: a.authoritative === true, has_entitlements: a.hasEntitlements === true },
    }));
  }
  if (skipped) warn.push(`${skipped} account(s) without an id, name or source were skipped.`);
  if (system) warn.push(`${system} SailPoint system account(s) left out (accounts within the tenant itself).`);
  if (orphans) warn.push(`${orphans} enabled uncorrelated (orphaned) account(s)${machines ? `, ${machines} of them machine accounts, kept for review` : ""}.`);
  if (leavers) warn.push(`${leavers} enabled account(s) belong to identities SailPoint marks inactive.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for an orphaned account or one left enabled for an inactive identity.");
  if (opts.reportedCount != null && opts.reportedCount > list.length) warn.push(`SailPoint reported ${opts.reportedCount} accounts but ${list.length} were read: the review is incomplete.`);
  return { assets: [], identities: ids, obs, coverage: [], warnings: warn, sourceLabel: label };
}

/* ---------- certification campaigns ---------- */
// From sailpoint-oss/api-specs (idn/v3): GET /v3/campaigns (getActiveCampaigns; scope idn:campaign:read, user levels
// ORG_ADMIN, CERT_ADMIN, REPORT_ADMIN; limit, offset, count; detail SLIM by default) returning SlimCampaign objects: id,
// name, description, deadline, type (MANAGER, SOURCE_OWNER, SEARCH, ROLE_COMPOSITION, MACHINE_ACCOUNT), status (PENDING,
// STAGED, CANCELING, ACTIVATING, ACTIVE, COMPLETING, COMPLETED, ERROR, ARCHIVED), created, totalCertifications,
// completedCertifications.

export function sailpointCampaigns(d: unknown): Record<string, unknown>[] {
  if (!Array.isArray(d)) throw new Error("Expecting a SailPoint GET /v3/campaigns response (a JSON array of campaigns).");
  return d.filter(isObjectLike);
}

/**
 * RAMP's access review check, one configuration finding per campaign: an active (or completing) campaign past its
 * deadline with certifications left is open, medium; one still within its deadline is noted as in progress; a completed
 * campaign is not open. Staged, pending and canceled campaigns aren't recorded; an ERROR campaign is kept for review.
 */
export function fromSailpointCampaigns(campaigns: Record<string, unknown>[], label: string, opts: { now?: Date } = {}): Batch {
  const now = opts.now ?? new Date(), nowIso = now.toISOString(), obs: Obs[] = [], warn: string[] = [];
  let overdue = 0, skipped = 0;
  for (const c of campaigns) {
    const id = s(c.id), status = s(c.status); if (!id || !status) continue;
    if (!["ACTIVE", "COMPLETING", "COMPLETED", "ERROR", "ARCHIVED"].includes(status)) { skipped++; continue; }
    const total = typeof c.totalCertifications === "number" ? c.totalCertifications : null, done = typeof c.completedCertifications === "number" ? c.completedCertifications : null;
    const deadline = s(c.deadline), dl = deadline ? Date.parse(deadline) : NaN;
    const left = total != null && done != null ? total - done : null;
    const late = (status === "ACTIVE" || status === "COMPLETING") && !Number.isNaN(dl) && dl < now.getTime() && (left == null || left > 0);
    if (late) overdue++;
    const open: boolean | null = status === "ERROR" ? null : late ? true : false;
    const progress = total != null && done != null ? `${done} of ${total} certification(s) complete` : "progress not reported";
    obs.push(emptyObs({
      type: "configuration", sourceId: `campaign:${id}`, title: `Access review: ${s(c.name) ?? id}`.slice(0, 300),
      description: [`SailPoint ${s(c.type) ?? ""} certification campaign, ${status}; ${progress}${deadline ? `; deadline ${deadline.slice(0, 10)}` : ""}.`, s(c.description) ?? "", "RAMP's check: an access review is finished by its deadline."].filter(Boolean).join(" ").slice(0, 4000),
      severity: late ? "medium" : open === null ? null : "info", statusOrig: late ? `overdue, ${left ?? "?"} left` : status, open, reviewNeeded: open === null,
      detectedAt: nowIso, observedAt: nowIso, firstSeen: iso(c.created),
      raw: { benchmark: "sailpoint-campaigns", campaign_id: id, type: s(c.type), status, deadline, total, completed: done },
    }));
  }
  if (overdue) warn.push(`${overdue} certification campaign(s) past their deadline with certifications left.`);
  if (skipped) warn.push(`${skipped} staged, pending or canceling campaign(s) not recorded.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for an access review past its deadline.");
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
