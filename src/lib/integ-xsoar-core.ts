// Cortex XSOAR incidents (POST /incidents/search). Pure. Built from the server API specification Palo Alto publishes in
// its demisto-py client (server_api_swagger.json): the API key in the Authorization header (and x-xdr-auth-id for keys
// that need it), SearchIncidentsData { filter: IncidentFilter { query, page, size (at most 1000), sort [Order { field,
// asc }] } } returning { data: [Incident], total }, and the Incident fields (id, name, type, category, details,
// severity, status, owner, created, occurred, modified, closed, closeReason, closeNotes, dueDate, sourceBrand,
// sourceInstance, playbookId, phase); the example query "-status:closed -category:job" is the specification's own.
// Severity and status are numbers there; their values are the ones Palo Alto's content repository defines
// (CommonServerPython: IncidentSeverity 0 unknown, 0.5 info, 1 low, 2 medium, 3 high, 4 critical; IncidentStatus 0
// pending, 1 active, 2 done, 3 archive). Not run against a live server.

import { emptyObs, type Batch, type Obs, type Severity } from "./integ-core.ts";
import { isObjectLike, isRecord } from "./guards-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string" || !v || v.startsWith("0001-01-01")) return null; const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

/** One search, newest change first; job incidents (scheduled tasks) left out as in the specification's example. */
export const xsoarSearch = (page: number, size: number) => ({ filter: { query: "-category:job", page, size, sort: [{ field: "modified", asc: false }] } });

export function xsoarPage(d: unknown): { data: Record<string, unknown>[]; total: number | null } {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !("data" in o)) throw new Error("Expecting a Cortex XSOAR incidents search response ({ \"data\": [...], \"total\": n }).");
  const t = Number(o.total);
  return { data: Array.isArray(o.data) ? o.data.filter(isObjectLike) : [], total: Number.isFinite(t) ? t : null };
}

const SEV = new Map<number, Severity | null>([[0, null], [0.5, "info"], [1, "low"], [2, "medium"], [3, "high"], [4, "critical"]]);
const STATUS: Record<number, string> = { 0: "pending", 1: "active", 2: "done", 3: "archive" };

/** Each incident is an alert (filed as an incident record). Pending and active are open; done and archived closed. */
export function fromXsoarIncidents(list: Record<string, unknown>[], label: string): Batch {
  const obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, unknownStatus = 0;
  for (const i of list) {
    const id = s(i.id), name = s(i.name);
    if (!id || !name) { skipped++; continue; }
    const st = typeof i.status === "number" ? STATUS[i.status] ?? null : null, sevNum = typeof i.severity === "number" ? i.severity : null;
    const open = st === "pending" || st === "active" ? true : st === "done" || st === "archive" ? false : null;
    if (open === null) unknownStatus++;
    obs.push(emptyObs({
      type: "alert", sourceId: `xsoar:${id}`, title: name.slice(0, 300),
      description: [s(i.details), `Type ${s(i.type) ?? "?"}${s(i.category) ? `, category ${i.category}` : ""}${s(i.sourceBrand) ? `, from ${i.sourceBrand}${s(i.sourceInstance) ? ` (${i.sourceInstance})` : ""}` : ""}.`,
        s(i.closeReason) ? `Closed: ${i.closeReason}${s(i.closeNotes) ? ` (${String(i.closeNotes).slice(0, 300)})` : ""}.` : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: sevNum != null ? `XSOAR severity ${sevNum}` : null, severity: sevNum != null ? SEV.get(sevNum) ?? null : null,
      statusOrig: st ?? (i.status != null ? `status ${i.status}` : null), open, reviewNeeded: open === null,
      detectedAt: iso(i.occurred) ?? iso(i.created), firstSeen: iso(i.occurred) ?? iso(i.created), lastSeen: iso(i.modified), observedAt: iso(i.closed) ?? iso(i.modified), confidence: "medium",
      raw: { incident_id: id, type: s(i.type), category: s(i.category), owner: s(i.owner), phase: s(i.phase), playbook: s(i.playbookId), source_brand: s(i.sourceBrand), source_instance: s(i.sourceInstance), due: iso(i.dueDate), closed: iso(i.closed), close_reason: s(i.closeReason) },
    }));
  }
  if (skipped) warn.push(`${skipped} incident(s) without an id or name were skipped.`);
  if (unknownStatus) warn.push(`${unknownStatus} incident(s) with a status RAMP doesn't know: kept for review.`);
  if (obs.length) warn.push("Incidents carry no asset or account here; link them to assets or people in the incident record.");
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
