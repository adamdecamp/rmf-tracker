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

import { isObjectLike, dig, asArray } from "./guards-core.ts";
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

export function falconAlerts(doc: unknown): Record<string, unknown>[] {
  if (Array.isArray(doc)) return doc;
  { const v = dig(doc, "resources"); if (Array.isArray(v)) return v; }
  { const v = dig(doc, "body", "resources"); if (Array.isArray(v)) return v; }
  throw new Error("No alerts: expecting the alerts entities response ({\"resources\": [...]}) or a list of alerts.");
}

export function fromFalconAlerts(list: Record<string, unknown>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  for (const a of list) {
    const id = s(a?.composite_id) ?? s(a?.id);
    if (!id || !a.name) { skipped++; continue; }
    // Device details aren't shown in the SDK sample, so they're used only when the alert carries them.
    const host = normHost(s(dig(a.device, "hostname"))), ip = s(dig(a.device, "local_ip"));
    const ref = s(dig(a.device, "device_id")) ?? host ?? (ip && isIp(ip) ? ip : null);
    if (ref && !assets.has(ref)) assets.set(ref, emptyAsset({ ref, hostname: host, ip: ip && isIp(ip) ? ip : null, agentId: s(dig(a.device, "device_id")) }));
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

/* ---------- CrowdStrike Falcon hosts ---------- */
// From CrowdStrike's official FalconPy SDK (src/falconpy/_endpoint/_hosts.py, hosts.py): GET /devices/combined/devices/v1
// (CombinedDevicesByFilter: "Returns full device records"; limit 1 to 10,000, default 100; offset "provided from the
// previous call as the 'next' value"; filter (FQL), sort, fields), with device fields device_id, hostname, local_ip,
// mac_address, os_version, platform_name, product_type_desc, machine_domain, serial_number, agent_version, status,
// reduced_functionality_mode, first_seen, last_seen. The SDK doesn't show where the "next" value sits in the response;
// RAMP reads meta.pagination.next and reports a shortfall against meta.pagination.total.

export const FALCON_HOST_FIELDS = "device_id,hostname,local_ip,mac_address,os_version,platform_name,product_type_desc,machine_domain,serial_number,agent_version,status,reduced_functionality_mode,first_seen,last_seen";

export function falconHostsPage(d: unknown): { hosts: Record<string, unknown>[]; next: string | null; total: number | null } {
  const o: unknown = d;
  if (Array.isArray(dig(o, "errors")) && dig(o, "errors", "length") && !Array.isArray(dig(o, "resources"))) throw new Error(`CrowdStrike hosts: ${String(dig(o, "errors", 0, "message") ?? "error").slice(0, 300)}`);
  if (!Array.isArray(dig(o, "resources"))) throw new Error("Expecting a CrowdStrike combined devices response ({ \"resources\": [...] }).");
  const n = dig(o, "meta", "pagination", "next"), t = Number(dig(o, "meta", "pagination", "total"));
  return { hosts: asArray(dig(o, "resources")).filter(isObjectLike), next: typeof n === "string" && n ? n : null, total: Number.isFinite(t) && dig(o, "meta", "pagination", "total") != null ? t : null };
}

/**
 * Hosts are assets keyed by the Falcon device ID (as alerts are). RAMP's sensor check, one finding per host: open when
 * the sensor hasn't been seen in `staleDays`, or runs in reduced functionality mode.
 */
export function fromFalconHosts(hosts: Record<string, unknown>[], label: string, opts: { staleDays: number; now?: Date }): Batch {
  const now = opts.now ?? new Date(), nowIso = now.toISOString(), cut = now.getTime() - opts.staleDays * 86400000;
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let stale = 0, rfm = 0;
  for (const h of hosts) {
    const id = s(h.device_id); if (!id) continue;
    const host = normHost(s(h.hostname)), dom = normHost(s(h.machine_domain)), ip = s(h.local_ip);
    const mac = s(h.mac_address)?.toLowerCase().replace(/-/g, ":") ?? null;
    assets.push(emptyAsset({ ref: id, hostname: host?.split(".")[0] ?? null, fqdn: host?.includes(".") ? host : host && dom ? `${host}.${dom}` : null, ip: ip && isIp(ip) ? ip : null, mac, agentId: id, os: s(h.os_version) ?? s(h.platform_name) }));
    const last = s(h.last_seen), lt = last ? Date.parse(last) : NaN;
    const isStale = !Number.isNaN(lt) && lt < cut, isRfm = String(h.reduced_functionality_mode ?? "").toLowerCase() === "yes";
    if (isStale) stale++; if (isRfm) rfm++;
    const reasons = [isStale ? `sensor last seen ${last!.slice(0, 10)}, over ${opts.staleDays} days ago` : "", isRfm ? "sensor in reduced functionality mode" : ""].filter(Boolean);
    obs.push(emptyObs({
      type: "configuration", assetRef: id, sourceId: `${id}|sensor`, title: `Falcon sensor health: ${s(h.hostname) ?? id}`,
      description: [reasons.length ? `${reasons.join("; ")}.` : "Sensor reporting.", `${s(h.platform_name) ?? ""} ${s(h.product_type_desc) ?? ""}`.trim(), s(h.agent_version) ? `Sensor ${h.agent_version}.` : "", s(h.status) && h.status !== "normal" ? `Host status ${h.status}.` : "", "RAMP's check: endpoint sensors report regularly and run with full functionality."].filter(Boolean).join(" "),
      severity: reasons.length ? "medium" : "info", statusOrig: reasons.join("; ") || "ok", open: reasons.length > 0, detectedAt: nowIso, observedAt: nowIso, lastSeen: last ? new Date(lt).toISOString() : null, provenance: "api",
      raw: { benchmark: "falcon-sensor", device_id: id, agent_version: s(h.agent_version), status: s(h.status), rfm: s(h.reduced_functionality_mode), platform: s(h.platform_name), serial: s(h.serial_number) },
    }));
  }
  if (stale) warn.push(`${stale} host(s) whose sensor hasn't been seen in ${opts.staleDays} days.`);
  if (rfm) warn.push(`${rfm} host(s) in reduced functionality mode.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for a sensor that is stale or in reduced functionality mode.");
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
