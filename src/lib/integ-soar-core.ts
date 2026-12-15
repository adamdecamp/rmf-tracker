// Splunk SOAR containers (events and cases), from the REST API. Pure. Built from Splunk's SOAR (On-premises) REST API
// reference (docs.splunk.com): token authentication with the ph-auth-token header (an Automation user's token), the
// query form /rest/container?page=..&page_size=..&sort=..&order=..&_filter_<field>=.. returning {count, num_pages,
// data}, and the container fields (id, name, label, description, severity Low / Medium / High or a custom name,
// status New / Open / Closed or a custom status, container_type default (events) or case, sensitivity, tags,
// source_data_identifier, start_time, end_time, open_time, close_time, due_time, artifact_count, owner_id). Not run
// against a live instance.

import { emptyObs, type Batch, type Obs, type Severity } from "./integ-core.ts";
import { isObjectLike, isRecord } from "./guards-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string" || !v) return null; const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

export function soarPage(d: unknown): { data: Record<string, unknown>[]; count: number | null; numPages: number | null } {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !Array.isArray(o.data)) throw new Error("Expecting a Splunk SOAR REST list response ({ \"count\", \"num_pages\", \"data\": [...] }).");
  const n = (v: unknown) => { const x = Number(v); return v == null || !Number.isFinite(x) ? null : x; };
  return { data: o.data.filter(isObjectLike), count: n(o.count), numPages: n(o.num_pages) };
}

const SEV: Record<string, Severity> = { low: "low", medium: "medium", high: "high" };

/**
 * Each container is an alert (RAMP files alerts as incident records). New and Open are open, Closed closed; a custom
 * status is kept for review. Severity Low, Medium and High map directly; a custom severity is kept as written.
 */
export function fromSoarContainers(list: Record<string, unknown>[], label: string): Batch {
  const obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, customStatus = 0, customSev = 0;
  for (const c of list) {
    const id = s(c.id), name = s(c.name);
    if (!id || !name) { skipped++; continue; }
    const st = (s(c.status) ?? "").toLowerCase(), sev = (s(c.severity) ?? "").toLowerCase();
    const open = st === "new" || st === "open" ? true : st === "closed" ? false : null;
    if (open === null) customStatus++;
    if (sev && !SEV[sev]) customSev++;
    obs.push(emptyObs({
      type: "alert", sourceId: `soar:${id}`, title: name.slice(0, 300),
      description: [s(c.description), `${c.container_type === "case" ? "Case" : "Event"} labelled ${s(c.label) ?? "?"}${s(c.sensitivity) ? `, sensitivity ${c.sensitivity}` : ""}.`, typeof c.artifact_count === "number" ? `${c.artifact_count} artifact(s) in SOAR.` : "",
        Array.isArray(c.tags) && c.tags.filter(Boolean).length ? `Tags: ${c.tags.filter(Boolean).slice(0, 10).join(", ")}.` : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: s(c.severity), severity: SEV[sev] ?? null, statusOrig: s(c.status), open, reviewNeeded: open === null,
      detectedAt: iso(c.start_time) ?? iso(c.open_time), firstSeen: iso(c.start_time), lastSeen: iso(c.end_time) ?? iso(c.close_time), observedAt: iso(c.close_time) ?? iso(c.open_time),
      confidence: "medium",
      raw: { container_id: Number(id), label: s(c.label), container_type: s(c.container_type), sensitivity: s(c.sensitivity), source_data_identifier: s(c.source_data_identifier), owner: s(c.owner_id ?? c.owner), due: iso(c.due_time), closed: iso(c.close_time), artifacts: c.artifact_count ?? null },
    }));
  }
  if (skipped) warn.push(`${skipped} container(s) without an id or name were skipped.`);
  if (customStatus) warn.push(`${customStatus} container(s) with a custom status: kept for review.`);
  if (customSev) warn.push(`${customSev} container(s) with a custom severity: kept as written, severity left unknown.`);
  if (obs.length) warn.push("Containers carry no asset or account here; link them to assets or people in the incident record.");
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
