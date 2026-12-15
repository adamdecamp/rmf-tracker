// Tenable Vulnerability Management (cloud) vulnerability export. Pure. Built from Tenable's developer documentation:
// POST /vulns/export (num_assets, filters in Unix seconds: last_found / last_fixed with state OPEN, REOPENED, FIXED),
// GET /vulns/export/{uuid}/status (QUEUED, PROCESSING, FINISHED, CANCELLED, ERROR; chunks_available), and
// GET /vulns/export/{uuid}/chunks/{id} (an array of vulnerabilities: asset, plugin, port, severity info..critical,
// state, ISO timestamps). Not run against a live container.

import { isObjectLike, asRecord, dig } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, sevFromCvss, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const first = (v: unknown) => (Array.isArray(v) ? s(v[0]) : s(v));
const SEV: Record<string, Severity> = { info: "info", low: "low", medium: "medium", high: "high", critical: "critical" };

/** Export requests for one sync: what was found since the cursor (open or reopened, and fixed), and what was fixed since it. */
export function tenableExportBodies(sinceSec: number, numAssets = 500) {
  const n = Math.min(5000, Math.max(50, Math.floor(numAssets)));
  return [
    { kind: "found" as const, body: { num_assets: n, include_plugin_output: false, filters: { state: ["OPEN", "REOPENED", "FIXED"], last_found: Math.floor(sinceSec) } } },
    { kind: "fixed" as const, body: { num_assets: n, include_plugin_output: false, filters: { state: ["FIXED"], last_fixed: Math.floor(sinceSec) } } },
  ];
}

export function tenableChunk(d: unknown): Record<string, unknown>[] {
  if (!Array.isArray(d)) throw new Error("Expecting a JSON array of vulnerabilities, as a Tenable export chunk is.");
  return d.filter(isObjectLike);
}

/**
 * Vulnerabilities as findings on their assets. OPEN and REOPENED are open, FIXED closed. Severity is Tenable's
 * (info to critical), else from the CVSS score. Assets carry Tenable's asset UUID, host names, the first IPv4 and MAC,
 * and the agent UUID, so they match the same hosts from Tenable.sc and Nessus.
 */
export function fromTenableVulns(list: Record<string, unknown>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  const seenObs = new Set<string>();
  for (const v of list) {
    const a = asRecord(v.asset), p = asRecord(v.plugin), auuid = s(a.uuid), pid = s(p.id);
    if (!auuid || !pid) { skipped++; continue; }
    if (!assets.has(auuid)) assets.set(auuid, emptyAsset({ ref: auuid, hostname: normHost(s(a.hostname)?.split(".")[0] ?? s(a.netbios_name)), fqdn: normHost(first(a.fqdn)), ip: first(a.ipv4), mac: first(a.mac_address)?.toLowerCase() ?? null,
      netbios: s(a.netbios_name), agentId: s(a.agent_uuid), os: Array.isArray(a.operating_system) ? a.operating_system.join("; ") || null : s(a.operating_system) }));
    const port = Number(dig(v.port, "port")) || null, proto = s(dig(v.port, "protocol"))?.toLowerCase() ?? null;
    const sid = `${auuid}|${pid}|${port ?? 0}|${proto ?? ""}`;
    if (seenObs.has(sid)) continue; seenObs.add(sid);
    const cvss3 = Number(p.cvss3_base_score), cvss2 = Number(p.cvss_base_score), score = Number.isFinite(cvss3) && cvss3 > 0 ? cvss3 : Number.isFinite(cvss2) && cvss2 > 0 ? cvss2 : null;
    const state = s(v.state)?.toUpperCase() ?? null;
    obs.push(emptyObs({
      type: "vulnerability", assetRef: auuid, sourceId: sid, title: cap(s(p.name) ?? `Plugin ${pid}`, 300), description: cap([s(p.synopsis), s(p.description)].filter(Boolean).join("\n\n"), 4000),
      severityOrig: s(v.severity), severity: SEV[String(v.severity)] ?? (score != null ? sevFromCvss(score) : null), cvss: score, cvssVersion: Number.isFinite(cvss3) && cvss3 > 0 ? "3" : score != null ? "2" : null,
      cves: Array.isArray(p.cve) ? p.cve.map(String).filter((c: string) => /^CVE-\d{4}-\d{4,}$/i.test(c)).map((c: string) => c.toUpperCase()) : [],
      pluginId: pid, port, protocol: proto, exploit: typeof p.exploit_available === "boolean" ? p.exploit_available : null, remediation: s(p.solution),
      detectedAt: iso(v.first_found), firstSeen: iso(v.first_found), lastSeen: iso(v.last_found) ?? iso(v.last_fixed), observedAt: iso(v.indexed) ?? iso(v.last_found),
      statusOrig: [state, s(v.severity_modification_type) && !/^none$/i.test(String(v.severity_modification_type)) ? `severity ${String(v.severity_modification_type).toLowerCase()}` : ""].filter(Boolean).join(", ") || null,
      open: state === "OPEN" || state === "REOPENED" ? true : state === "FIXED" ? false : null,
      raw: { plugin_family: s(p.family), vpr: dig(p.vpr, "score") ?? null, epss: p.epss_score ?? null, last_fixed: iso(v.last_fixed), finding_id: s(v.finding_id), source: s(v.source) },
    }));
  }
  if (skipped) warn.push(`${skipped} record(s) without an asset UUID or plugin ID were skipped.`);
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
