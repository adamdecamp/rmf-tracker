import "server-only";
import { connectorHealth } from "./integ-reminder-core";
import type { Connector } from "./integ";

// JSON shapes for the integration endpoints of the REST API: stored JSON columns parsed, internal keys left out.

const arr = (v: unknown): unknown[] => { try { const x = JSON.parse(String(v ?? "[]")); return Array.isArray(x) ? x : []; } catch { return []; } };

export function apiFinding(r: Record<string, unknown>) {
  return {
    id: r.id, type: r.type, title: r.title, status: r.status, severity: r.severity ?? null, risk: r.risk ?? null, risk_reasons: arr(r.risk_why),
    cves: arr(r.cves), cwes: arr(r.cwes), stig_rule: r.stig_rule ?? null, kev: !!r.kev, exploit: r.exploit == null ? null : !!r.exploit,
    system_id: r.system_id ?? null, system: r.system ?? null, asset_id: r.asset_id ?? null, asset: r.asset ?? null,
    sources: typeof r.sources === "string" ? r.sources.split(",") : undefined, observations: r.obs || undefined,
    first_seen: r.first_seen, last_seen: r.last_seen ?? null, due_date: r.due_date ?? null, owner: r.owner ?? null, needs_review: !!r.review, marking: r.marking || null,
    poam_id: r.poam_id ?? null, incident_id: r.incident_id ?? null, grouping: r.corr_why ?? undefined,
    exception: r.exception_until ? { until: r.exception_until, note: r.exception_note ?? null } : undefined, status_note: r.status_note ?? undefined,
  };
}

export function apiObservation(o: Record<string, unknown>, raw: boolean) {
  return {
    id: o.id, product: o.product, connector: o.connector ?? null, also_reported_by: arr(o.sources).filter((s) => s !== o.product), state: o.state,
    title: o.title, severity_original: o.severity_orig ?? null, severity: o.severity ?? null, cvss: o.cvss ?? null, cves: arr(o.cves), plugin_id: o.plugin_id ?? null, port: o.port ?? null, protocol: o.protocol ?? null,
    stig_rule: o.stig_rule ?? null, status_original: o.status_orig ?? null, detected_at: o.detected_at ?? null, observed_at: o.observed_at ?? null, first_seen: o.first_seen ?? null, last_seen: o.last_seen ?? null,
    ingested_at: o.ingested_at, provenance: o.provenance, confidence: o.confidence, needs_review: !!o.review, source_id: o.source_id, source_ref: o.source_ref ?? null, remediation: o.remediation ?? null, marking: o.marking || null,
    ...(raw ? { raw: (() => { try { return JSON.parse(String(o.raw ?? "{}")); } catch { return null; } })() } : {}),
  };
}

/** A connector without its settings (which name secret environment variables), with its health. */
export const apiConnector = (c: Connector) => ({
  id: c.id, name: c.name, product: c.product, type: c.impl, system_id: c.system_id, environment: c.environment, marking: c.marking || null, enabled: !!c.enabled,
  schedule_minutes: c.schedule_minutes, health: connectorHealth(c).label, last_attempt_at: c.last_attempt_at, last_success_at: c.last_success_at, last_error: c.last_error,
});

/** limit and offset from the query: limit 1 to 1000 (default 200). Whole numbers only, since SQLite refuses a fractional LIMIT or OFFSET. */
export function page(q: URLSearchParams) {
  const int = (v: string | null) => Math.floor(Number(v));
  const limit = Math.min(1000, Math.max(1, int(q.get("limit")) || 200)), offset = Math.min(1_000_000_000, Math.max(0, int(q.get("offset")) || 0));
  return { limit, offset };
}
