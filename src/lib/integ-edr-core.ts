// CrowdStrike Falcon alerts and Splunk search exports, for the integration layer. Pure.
//
// CrowdStrike: built from CrowdStrike's public SDK (FalconPy) source and samples, since the API reference needs a login:
// POST /oauth2/token (client_id, client_secret, form-encoded), GET /alerts/queries/alerts/v2 (limit up to 10000, offset,
// sort "<field|direction>", meta.pagination.total), POST /alerts/entities/alerts/v2 with composite_ids. The alert fields
// read are those the SDK's own sample reads (composite_id, name, description, severity_name, status, created_timestamp,
// updated_timestamp, product, tactic, technique, assigned_to_name); device details are read only if present.
//
// Splunk: POST /services/search/v2/jobs/export (Splunk REST API Reference) with search, earliest_time, latest_time and
// output_mode=csv; the rows go through the same column mappings as the mapped CSV/JSON connector, so no Enterprise
// Security field names are assumed.

import { emptyObs, emptyAsset, normHost, isIp, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/* ---------- CrowdStrike Falcon ---------- */

/** API hosts per cloud, from CrowdStrike's SDK configuration page. Government clouds aren't auto-discovered there. */
export const FALCON_CLOUDS: Record<string, string> = {
  "us-1": "https://api.crowdstrike.com", "us-2": "https://api.us-2.crowdstrike.com", "us-3": "https://api.us-3.crowdstrike.com",
  "eu-1": "https://api.eu-1.crowdstrike.com", "us-gov-1": "https://api.laggar.gcw.crowdstrike.com", "us-gov-2": "https://api.us-gov-2.crowdstrike.mil",
};

const FALCON_SEV: Record<string, Severity> = { critical: "critical", high: "high", medium: "medium", low: "low", informational: "info", info: "info" };

export function falconAlerts(doc: any): Record<string, any>[] {
  if (Array.isArray(doc)) return doc;
  if (Array.isArray(doc?.resources)) return doc.resources;
  if (Array.isArray(doc?.body?.resources)) return doc.body.resources;
  throw new Error("No alerts: expecting the alerts entities response ({\"resources\": [...]}) or a list of alerts.");
}

export function fromFalconAlerts(list: Record<string, any>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  for (const a of list) {
    const id = s(a?.composite_id) ?? s(a?.id);
    if (!id || !a.name) { skipped++; continue; }
    // Device details aren't shown in the SDK sample, so they're used only when the alert carries them.
    const host = normHost(s(a.device?.hostname)), ip = s(a.device?.local_ip);
    const ref = s(a.device?.device_id) ?? host ?? (ip && isIp(ip) ? ip : null);
    if (ref && !assets.has(ref)) assets.set(ref, emptyAsset({ ref, hostname: host, ip: ip && isIp(ip) ? ip : null, agentId: s(a.device?.device_id) }));
    const sevName = s(a.severity_name), status = s(a.status)?.toLowerCase() ?? null;
    obs.push(emptyObs({
      type: "alert", assetRef: ref, sourceId: id, sourceRef: s(a.falcon_host_link), title: cap(String(a.name), 300), description: cap(s(a.description) ?? "", 4000),
      severityOrig: sevName ? `Falcon ${sevName}` : null, severity: sevName ? FALCON_SEV[sevName.toLowerCase()] ?? null : null,
      detectedAt: iso(a.created_timestamp), firstSeen: iso(a.created_timestamp), lastSeen: iso(a.updated_timestamp) ?? iso(a.created_timestamp), observedAt: iso(a.updated_timestamp),
      statusOrig: status, open: status === "closed" ? false : status === "new" || status === "in_progress" || status === "reopened" ? true : null,
      confidence: ref ? "high" : "low", reviewNeeded: !ref,
      raw: { product: s(a.product), tactic: s(a.tactic), technique: s(a.technique), assigned_to: s(a.assigned_to_name) },
    }));
  }
  if (skipped) warn.push(`${skipped} alert(s) without an id or name were skipped.`);
  if (obs.length && !assets.size) warn.push("These alerts carry no device details, so they are not tied to an asset.");
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/* ---------- Splunk ---------- */

/** SPL commands that write data or send it elsewhere; a read-only connector refuses searches that use them. */
const SPL_WRITES = ["collect", "outputlookup", "outputcsv", "outputtext", "delete", "sendemail", "sendalert", "tscollect", "mcollect", "meventcollect", "summaryindex", "sichart", "sirare", "sistats", "sitimechart", "sitop", "script", "runshellscript", "dbxoutput", "dbxquery"];

export function splunkSearchProblem(spl: string): string | null {
  const q = spl.trim();
  if (!q) return "Enter the search to run, such as: search index=notable";
  if (!/^(search\s|\|)/i.test(q)) return "Start the search with \"search\" or a generating command (\"| ...\").";
  const used = SPL_WRITES.filter((c) => new RegExp(`\\|\\s*${c}\\b`, "i").test(q) || new RegExp(`^\\|?\\s*${c}\\b`, "i").test(q));
  if (used.length) return `This connector only reads: the search can't use ${used.join(", ")}.`;
  if (q.length > 4000) return "The search is longer than 4,000 characters.";
  return null;
}

/** Export output can repeat the CSV header between chunks; keep the first. */
export function dedupeCsvHeader(text: string) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const head = lines[0];
  return [head, ...lines.slice(1).filter((l) => l !== head)].join("\n");
}

/** Splunk accepts a UTC time with fractional seconds for earliest_time and latest_time. */
export const splunkTime = (ms: number) => (ms / 1000).toFixed(3);
