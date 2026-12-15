// Palo Alto Networks Prisma Cloud (CSPM) alerts. Pure. Built from pan.dev (Prisma Cloud CSPM API): POST /login
// (username = access key ID, password = secret key, optional prismaId) returning a JWT "token" used in x-redlock-auth;
// GET /v2/alert with a relative time range (timeType=relative, timeAmount, timeUnit), detailed=true, limit and
// pageToken / nextPageToken; alert.status open, dismissed, snoozed, resolved, pending_resolution; policy.severity
// critical .. informational; policy.policyType config / network / audit_event; resource id, rrn, name, cloudType,
// accountId, regionId, resourceType; policy.complianceMetadata standardName, requirementId, sectionId. Times are Unix
// milliseconds. Not run against a live tenant.

import { isObjectLike, asRecord } from "./guards-core.ts";
import { emptyObs, emptyAsset, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const ms = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null; };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const SEV: Record<string, Severity> = { critical: "critical", high: "high", medium: "medium", low: "low", informational: "info" };

export function prismaPage(d: unknown): { items: Record<string, unknown>[]; next: string | null } {
  const o = d as { items?: unknown; nextPageToken?: unknown };
  if (!o || typeof o !== "object" || !Array.isArray(o.items)) throw new Error("Expecting a Prisma Cloud alerts response ({ \"items\": [...] }).");
  return { items: o.items.filter(isObjectLike) as Record<string, unknown>[], next: typeof o.nextPageToken === "string" && o.nextPageToken ? o.nextPageToken : null };
}

/** SP 800-53 controls a policy's compliance metadata names, when the standard is SP 800-53. */
function controlsOf(meta: unknown): string[] {
  const out = new Set<string>();
  for (const m of Array.isArray(meta) ? meta as Record<string, unknown>[] : []) {
    if (!/800-53/i.test(String(m?.standardName ?? ""))) continue;
    for (const v of [m.requirementId, m.sectionId]) for (const x of String(v ?? "").matchAll(/\b([A-Z]{2})-(\d{1,2})(\(\d{1,2}\))?/g)) out.add(`${x[1]}-${Number(x[2])}${x[3] ?? ""}`);
  }
  return [...out];
}

/**
 * Alerts as findings on their cloud resources: configuration policies as configuration findings, network and audit
 * event policies as alerts. open and pending_resolution are open, resolved closed (as is dismissed, with the reason
 * kept); snoozed is left for review. SP 800-53 controls in the policy's compliance mappings are kept on the finding.
 */
export function fromPrismaAlerts(list: Record<string, unknown>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  for (const a of list) {
    const id = s(a.id), p = asRecord(a.policy), r = asRecord(a.resource);
    if (!id) { skipped++; continue; }
    const rid = s(r.rrn) ?? s(r.id);
    const ref = rid ? `prisma:${rid.toLowerCase()}` : null;
    if (ref && !assets.has(ref)) assets.set(ref, emptyAsset({ ref, kind: "cloud", cloudId: s(r.id) ?? rid, hostname: null }));
    const status = s(a.status)?.toLowerCase() ?? null;
    const compliance = (Array.isArray(p.complianceMetadata) ? p.complianceMetadata as Record<string, unknown>[] : []).slice(0, 20).map((m) => [s(m.standardName), s(m.requirementId), s(m.sectionId)].filter(Boolean).join(" ")).filter(Boolean);
    obs.push(emptyObs({
      type: p.policyType === "config" ? "configuration" : "alert", assetRef: ref, sourceId: id, title: cap(`${s(p.name) ?? s(a.policyId) ?? "Prisma Cloud alert"}${s(r.name) ? ` (${r.name})` : ""}`, 300),
      description: cap([s(p.description), s(a.reason) ? `Reason: ${a.reason}` : "", [s(r.cloudType), s(r.accountId) ?? s(r.account), s(r.regionId) ?? s(r.region), s(r.resourceType)].filter(Boolean).length ? `Resource: ${[s(r.cloudType), s(r.account) ?? s(r.accountId), s(r.region) ?? s(r.regionId), s(r.resourceType)].filter(Boolean).join(" / ")}` : "",
        compliance.length ? `Compliance: ${compliance.join("; ")}` : ""].filter(Boolean).join("\n"), 4000),
      severityOrig: s(p.severity), severity: SEV[String(p.severity)] ?? null, controls: controlsOf(p.complianceMetadata), remediation: s(p.recommendation),
      detectedAt: ms(a.alertTime) ?? ms(a.firstSeen), firstSeen: ms(a.firstSeen) ?? ms(a.alertTime), lastSeen: ms(a.lastSeen), observedAt: ms(a.lastUpdated),
      statusOrig: [status, s(a.dismissalNote)].filter(Boolean).join(", ") || null,
      open: status === "open" || status === "pending_resolution" ? true : status === "resolved" || status === "dismissed" ? false : null,
      reviewNeeded: status === "snoozed" || !ref, confidence: ref ? "high" : "medium",
      raw: { policy_id: s(a.policyId) ?? s(p.policyId), policy_type: s(p.policyType), cloud: s(r.cloudType), account: s(r.accountId), region: s(r.regionId), resource_type: s(r.resourceType), rrn: s(r.rrn), compliance, dismissed_by: s(a.dismissedBy) },
    }));
  }
  if (skipped) warn.push(`${skipped} alert(s) without an id were skipped.`);
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
