// Nozomi Networks Guardian / CMC nodes and node vulnerabilities through the N2OS OpenAPI query endpoint. Pure. Built from
// Nozomi's technical documentation (technicaldocs.nozominetworks.com): N2OS SDK "OpenAPI" (Setup: Basic authentication
// or OpenAPI keys; Throttling: 60 requests a minute, 429 with Retry-After), "Data integration best practices" (GET
// /api/open/query/do?query=..., URI-encoded, answering { header, result, total }), the data model reference for nodes
// (id, label, ip, mac_address, os, firmware_version, vendor, product_name, type, zone, level, is_broadcast, is_public,
// is_confirmed, last_activity_time) and node_cves (id, node_id, cve, cve_score, cve_summary, cwe_id, cwe_name, time,
// likelihood, resolved, resolution_reason, latest_hotfix, minimum_hotfix), and the Guardian query commands (select, head).
// The query endpoint documents no paging, so RAMP asks for up to a fixed number of rows and says when it hits the limit.
// Not run against a live sensor.

import { emptyObs, emptyAsset, isIp, sevFromCvss, type Batch, type Obs, type AssetObs } from "./integ-core.ts";

export const NOZOMI_NODE_LIMIT = 20000;
export const NOZOMI_CVE_LIMIT = 50000;
export const NOZOMI_NODES = `nodes | select id label ip mac_address os firmware_version vendor product_name type zone level is_broadcast is_public is_confirmed last_activity_time | head ${NOZOMI_NODE_LIMIT}`;
export const NOZOMI_CVES = `node_cves | select id node_id cve cve_score cve_summary cwe_id cwe_name time likelihood resolved resolution_reason latest_hotfix minimum_hotfix | head ${NOZOMI_CVE_LIMIT}`;

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const ms = (v: unknown) => { const n = num(v); return n && n > 0 ? new Date(n).toISOString() : null; };

export function nozomiRows(d: unknown): Record<string, any>[] {
  const o = d as any;
  if (o && typeof o === "object" && !Array.isArray(o) && o.error) throw new Error(`Nozomi OpenAPI: ${String(o.error).slice(0, 300)}`);
  if (!Array.isArray(o?.result)) throw new Error("Expecting a Nozomi OpenAPI query response ({ \"header\", \"result\": [...], \"total\" }).");
  return o.result.filter((x: unknown) => !!x && typeof x === "object");
}

/**
 * Nodes that are real, local devices (not broadcast or public addresses) are assets. Each node CVE is a vulnerability
 * with the CVSS score Nozomi gives; one Nozomi reports as resolved by an installed patch is not open. When both lists
 * were read in full, the batch covers the nodes for vulnerabilities, so a CVE that stops appearing becomes "not
 * detected", never closed.
 */
export function fromNozomi(nodes: Record<string, any>[], cves: Record<string, any>[], label: string, opts: { complete: boolean }): Batch {
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [], known = new Map<string, Record<string, any>>();
  let skipped = 0, low = 0, resolved = 0, orphan = 0;
  for (const n of nodes) {
    const id = s(n.id); if (!id) continue;
    if (n.is_broadcast === true || n.is_public === true) { skipped++; continue; }
    known.set(id, n);
    const ip = s(n.ip), lab = s(n.label);
    assets.push(emptyAsset({ ref: `nozomi:${id}`, hostname: lab && !isIp(lab) && !/\s/.test(lab) ? lab.toLowerCase().split(".")[0] : null, fqdn: lab && !isIp(lab) && /^[\w-]+(\.[\w-]+)+$/.test(lab) ? lab.toLowerCase() : null,
      ip: ip && isIp(ip) ? ip : null, mac: s(n.mac_address)?.toLowerCase() ?? null, os: s(n.os) ?? (s(n.firmware_version) ? `firmware ${n.firmware_version}` : null) }));
  }
  for (const v of cves) {
    const nid = s(v.node_id), cve = s(v.cve)?.toUpperCase();
    if (!nid || !cve || !/^CVE-\d{4}-\d{4,}$/.test(cve)) continue;
    const n = known.get(nid); if (!n) { orphan++; continue; }
    const score = num(v.cve_score), like = num(v.likelihood), fixed = v.resolved === true;
    if (fixed) resolved++; if (like != null && like < 0.5) low++;
    const where = [s(n.label), [s(n.vendor), s(n.product_name)].filter(Boolean).join(" "), s(n.firmware_version) ? `firmware ${n.firmware_version}` : s(n.os), s(n.zone) ? `zone ${n.zone}` : ""].filter(Boolean).join(", ");
    obs.push(emptyObs({
      type: "vulnerability", assetRef: `nozomi:${nid}`, sourceId: `${nid}|${cve}`, title: `${cve}${s(n.product_name) ? ` in ${n.product_name}` : ""}`.slice(0, 300),
      description: [where ? `Node: ${where}.` : "", s(v.cve_summary) ?? "", like != null ? `Nozomi likelihood ${like}.` : "", fixed ? `Resolved by an installed patch${s(v.resolution_reason) ? ` (${v.resolution_reason})` : ""}.` : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: score != null ? String(score) : null, severity: sevFromCvss(score), cvss: score, cves: [cve], cwes: s(v.cwe_id) ? [String(v.cwe_id).startsWith("CWE-") ? String(v.cwe_id) : `CWE-${v.cwe_id}`] : [],
      remediation: s(v.latest_hotfix) ? `Install ${v.latest_hotfix}${s(v.minimum_hotfix) && v.minimum_hotfix !== v.latest_hotfix ? ` (at least ${v.minimum_hotfix})` : ""}.` : null,
      statusOrig: fixed ? "resolved" : "detected", open: !fixed, reviewNeeded: like != null && like < 0.5, firstSeen: ms(v.time), lastSeen: ms(n.last_activity_time), observedAt: ms(n.last_activity_time), provenance: "api",
      raw: { node_id: nid, node_type: s(n.type), purdue_level: s(n.level), zone: s(n.zone), likelihood: like, cwe_name: s(v.cwe_name), resolution_reason: s(v.resolution_reason) },
    }));
  }
  if (skipped) warn.push(`${skipped} broadcast or public address node(s) left out.`);
  if (low) warn.push(`${low} CVE(s) with a Nozomi likelihood under 0.5, kept for review.`);
  if (resolved) warn.push(`${resolved} CVE(s) Nozomi reports as resolved by an installed patch, recorded as not open.`);
  if (orphan) warn.push(`${orphan} CVE row(s) for nodes not in the node list, left out.`);
  if (obs.length) warn.push("Severity is read from Nozomi's CVSS score (the CVSS version isn't given).");
  if (!opts.complete) warn.push("A list reached RAMP's row limit, so nothing is marked not detected from this sync.");
  return { assets, identities: [], obs, coverage: opts.complete && assets.length ? [{ assetRefs: assets.map((a) => a.ref), scope: "vuln" }] : [], warnings: warn, sourceLabel: label };
}
