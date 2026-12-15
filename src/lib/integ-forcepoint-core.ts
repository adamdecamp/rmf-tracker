// Forcepoint DLP incidents through the Forcepoint DLP REST API. Pure. Built from Forcepoint's DLP REST API Guide
// (help.forcepoint.com/dlp/10.3.0/restapi): POST /dlp/rest/v1/auth/refresh-token with username and password headers
// (Application administrators only) answers { refresh_token, access_token, ... }; POST /dlp/rest/v1/auth/access-token with
// "refresh-token: Bearer ..." renews the 15-minute access token; POST /dlp/rest/v1/incidents with "Authorization: Bearer"
// and { type: INCIDENTS | DISCOVERY, from_date, to_date ("dd/MM/yyyy HH:mm:ss"), sort_by: INSERT_DATE } answers
// { incidents, total_count, total_returned }, at most 10,000 incidents a response (420 when none are found). Incident
// fields: id, severity (HIGH, MEDIUM, LOW), action, status (NEW, IN_PROCESS, CLOSE, FALSE_POSITIVE, ESCALATED or custom;
// the guide's example shows "Closed"), channel, policies, destination, details, event_id, incident_time, event_time,
// detected_by, endpoint_type, file_name, file_path, ignored_incidents. The guide doesn't say which time zone the dates use;
// RAMP sends and reads them as UTC and re-reads an hour of overlap. Not run against a live server.

import { emptyObs, type Batch, type Obs, type Severity } from "./integ-core.ts";
import { isObjectLike, isRecord } from "./guards-core.ts";

const pad = (n: number) => String(n).padStart(2, "0");
/** "dd/MM/yyyy HH:mm:ss" in UTC. */
export const fpDate = (ms: number) => { const d = new Date(ms); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
export const fpParse = (v: unknown) => { const m = typeof v === "string" ? v.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/) : null; return m ? new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6]))).toISOString() : null; };

export function fpIncidents(d: unknown): { incidents: Record<string, unknown>[]; total: number; returned: number } {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !Array.isArray(o.incidents)) throw new Error("Expecting a Forcepoint DLP Get Incidents response ({ \"incidents\": [...], \"total_count\", \"total_returned\" }).");
  const inc = o.incidents.filter(isObjectLike);
  const n = (v: unknown, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);
  return { incidents: inc, total: n(o.total_count, inc.length), returned: n(o.total_returned, inc.length) };
}

/** Splits [from, to) into windows of at most `size` ms. */
export function fpWindows(from: number, to: number, size: number): [number, number][] {
  const out: [number, number][] = [];
  for (let a = from; a < to; a += size) out.push([a, Math.min(to, a + size)]);
  return out;
}

const SEV: Record<string, Severity> = { high: "high", medium: "medium", low: "low" };
const s = (v: unknown) => (v == null || v === "" ? null : typeof v === "object" ? JSON.stringify(v) : String(v));

/**
 * Each incident is an alert. NEW, IN_PROCESS and ESCALATED are open; CLOSE (or Closed) is closed in Forcepoint; a false
 * positive and any custom status are kept for review. Incidents Forcepoint marks ignored are kept for review too.
 */
export function fromForcepoint(incidents: Record<string, unknown>[], kind: "INCIDENTS" | "DISCOVERY", label: string): Batch {
  const obs: Obs[] = [], warn: string[] = [], custom = new Set<string>();
  let fp = 0, ignored = 0;
  for (const i of incidents) {
    const id = s(i.id); if (!id) continue;
    const st = (s(i.status) ?? "").trim(), k = st.toUpperCase().replace(/\s+/g, "_");
    let open: boolean | null = null;
    if (["NEW", "IN_PROCESS", "ESCALATED"].includes(k)) open = true;
    else if (k === "CLOSE" || k === "CLOSED") open = false;
    else if (k === "FALSE_POSITIVE") fp++;
    else custom.add(st || "(none)");
    const ign = i.ignored_incidents === true; if (ign) { ignored++; if (open) open = null; }
    const what = [s(i.policies) ? `Policies: ${i.policies}` : "", s(i.channel) ? `channel ${i.channel}` : "", s(i.action) ? `action ${i.action}` : ""].filter(Boolean).join(", ");
    obs.push(emptyObs({
      type: "alert", sourceId: `${kind === "DISCOVERY" ? "discovery" : "incident"}:${id}`, sourceRef: id,
      title: `${kind === "DISCOVERY" ? "DLP discovery" : "DLP incident"}: ${s(i.policies) ?? "policy match"}${s(i.channel) ? ` (${i.channel})` : ""}`.slice(0, 300),
      description: [what ? `${what}.` : "", s(i.details) ? `Details: ${i.details}.` : "", s(i.destination) ? `Destination: ${i.destination}.` : "", s(i.file_name) ?? s(i.file_path) ? `File: ${s(i.file_name) ?? s(i.file_path)}.` : "", s(i.detected_by) ? `Detected by ${i.detected_by}.` : "", ign ? "Marked ignored in Forcepoint." : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: s(i.severity), severity: SEV[(s(i.severity) ?? "").toLowerCase()] ?? null, statusOrig: st || null, open, reviewNeeded: open === null,
      detectedAt: fpParse(i.incident_time), firstSeen: fpParse(i.event_time) ?? fpParse(i.incident_time), observedAt: fpParse(i.incident_time), provenance: "api",
      raw: { incident_id: id, kind, event_id: s(i.event_id), action: s(i.action), channel: s(i.channel), policies: s(i.policies), endpoint_type: s(i.endpoint_type), detected_by: s(i.detected_by), assigned_to: s(i.assigned_to), tag: s(i.tag), maximum_matches: i.maximum_matches ?? null, partition_index: i.partition_index ?? null },
    }));
  }
  if (fp) warn.push(`${fp} incident(s) marked false positive in Forcepoint, kept for review.`);
  if (ignored) warn.push(`${ignored} incident(s) Forcepoint marks ignored, kept for review.`);
  if (custom.size) warn.push(`Statuses not in Forcepoint's list, kept for review: ${[...custom].slice(0, 8).join(", ")}.`);
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
