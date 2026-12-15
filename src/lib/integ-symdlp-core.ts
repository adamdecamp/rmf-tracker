// Symantec Data Loss Prevention (Enforce Server) incidents through the DLP REST API v2. Pure. Built from Broadcom's DLP API
// documentation (apidocs.securitycloud.symantec.com: "DLP API Overview" and the version 16.1 Incident Lists swagger):
// HTTP Basic, with the JSESSIONID cookie reused during a session; POST /ProtectManager/webservices/v2/incidents with an
// IncidentQueryRequest { select: [{ name }], filter, orderBy: [{ field: { name }, order }], limit (capped at 10,000) }
// answering { incidents: [{ <selected column>: value }] }; dates are ISO "yyyy-MM-dd'T'HH:mm:ss" without a zone. Columns
// used: incidentId, creationDate, detectionDate, incidentDateLastUpdated, policyName, severityId (1 High, 2 Medium, 3 Low,
// 4 Info), incidentStatusName, messageSource (NETWORK, DISCOVER, ENDPOINT ...), messageTypeId, matchCount, isHidden,
// endpointMachineName, endpointMachineIpAddress, networkSenderIdentifier, recipientIdentifier, messageSubject,
// discoverName, discoverServer, discoverUrl, detectionServerName. Statuses are configurable in Enforce; Broadcom's own
// sample lists New, Escalated, Investigation, Resolved and Dismissed. Not run against a live Enforce Server.

import { emptyObs, emptyAsset, isIp, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";
import { isObjectLike, isRecord } from "./guards-core.ts";

export const SYMDLP_COLUMNS = ["incidentId", "creationDate", "detectionDate", "incidentDateLastUpdated", "policyName", "severityId", "incidentStatusName", "messageSource", "messageTypeId", "matchCount", "isHidden",
  "endpointMachineName", "endpointMachineIpAddress", "networkSenderIdentifier", "recipientIdentifier", "messageSubject", "discoverName", "discoverServer", "discoverUrl", "detectionServerName"];

/** An incident list request: created at or after `since` (the Enforce Server's own date text), oldest first. */
export function symdlpQuery(since: string, limit: number) {
  return {
    select: SYMDLP_COLUMNS.map((name) => ({ name })),
    filter: { filterType: "localDateTime", operandOne: { name: "creationDate" }, operator: "GTE", operandTwoValues: [since] },
    orderBy: [{ field: { name: "creationDate" }, order: "ASC" }, { field: { name: "incidentId" }, order: "ASC" }],
    limit,
  };
}

export function symdlpIncidents(d: unknown): Record<string, unknown>[] {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !Array.isArray(o.incidents)) throw new Error("Expecting a Symantec DLP incident list response ({ \"incidents\": [...] }).");
  return o.incidents.filter(isObjectLike);
}

/** "yyyy-MM-ddTHH:mm:ss" (no zone) for a time; RAMP uses UTC only for the first sync's lookback. */
export const symdlpDate = (ms: number) => new Date(ms).toISOString().slice(0, 19);
const iso = (v: unknown) => { if (typeof v !== "string" || !v) return null; const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const SEV: Record<number, Severity> = { 1: "high", 2: "medium", 3: "low", 4: "info" };

/**
 * Each incident is an alert with Symantec's severity. New, Escalated and Investigation are open, Resolved is closed in
 * Enforce; Dismissed, custom statuses and hidden incidents are kept for review. Endpoint incidents name the computer,
 * which becomes an asset.
 */
export function fromSymantecDlp(incidents: Record<string, unknown>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [], custom = new Set<string>();
  let dismissed = 0, hidden = 0;
  for (const i of incidents) {
    const id = s(i.incidentId); if (!id) continue;
    const st = s(i.incidentStatusName) ?? "", k = st.toLowerCase().replace(/^incident\.status\./, "");
    let open: boolean | null = null;
    if (["new", "escalated", "investigation"].includes(k)) open = true;
    else if (k === "resolved") open = false;
    else if (k === "dismissed") dismissed++;
    else custom.add(st || "(none)");
    if (i.isHidden === true) { hidden++; if (open) open = null; }
    let assetRef: string | null = null;
    const host = s(i.endpointMachineName)?.toLowerCase(), ip = s(i.endpointMachineIpAddress);
    if (host || (ip && isIp(ip))) {
      assetRef = `symdlp:${host ?? ip}`;
      if (!assets.has(assetRef)) assets.set(assetRef, emptyAsset({ ref: assetRef, hostname: host && !isIp(host) ? (host.split(".")[0] ?? null) : null, fqdn: host?.includes(".") && !isIp(host) ? host : null, ip: ip && isIp(ip) ? ip : null }));
    }
    const src = s(i.messageSource), sev = typeof i.severityId === "number" ? SEV[i.severityId] ?? null : null;
    obs.push(emptyObs({
      type: "alert", assetRef, sourceId: `incident:${id}`, sourceRef: id, title: `DLP incident: ${s(i.policyName) ?? "policy match"}${src ? ` (${src})` : ""}`.slice(0, 300),
      description: [s(i.messageSubject) ? `Subject: ${i.messageSubject}.` : "", s(i.networkSenderIdentifier) ? `Sender: ${i.networkSenderIdentifier}.` : "", s(i.recipientIdentifier) ? `Recipient: ${i.recipientIdentifier}.` : "",
        s(i.discoverName) ? `Resource: ${i.discoverName}${s(i.discoverServer) ? ` on ${i.discoverServer}` : ""}.` : "", s(i.discoverUrl) ?? "", typeof i.matchCount === "number" ? `${i.matchCount} match(es).` : "", s(i.detectionServerName) ? `Detected by ${i.detectionServerName}.` : "", i.isHidden === true ? "Hidden in Enforce." : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: typeof i.severityId === "number" ? String(i.severityId) : null, severity: sev, statusOrig: st || null, open, reviewNeeded: open === null,
      detectedAt: iso(i.detectionDate) ?? iso(i.creationDate), firstSeen: iso(i.detectionDate), observedAt: iso(i.incidentDateLastUpdated) ?? iso(i.creationDate), provenance: "api",
      raw: { incident_id: id, message_source: src, message_type_id: i.messageTypeId ?? null, policy: s(i.policyName), created: s(i.creationDate), detection_server: s(i.detectionServerName) },
    }));
  }
  if (dismissed) warn.push(`${dismissed} dismissed incident(s), kept for review.`);
  if (hidden) warn.push(`${hidden} hidden incident(s), kept for review.`);
  if (custom.size) warn.push(`Statuses other than New, Escalated, Investigation, Resolved and Dismissed, kept for review: ${[...custom].slice(0, 8).join(", ")}.`);
  if (obs.length) warn.push("Enforce dates carry no time zone; RAMP reads them as UTC.");
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
