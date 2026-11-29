import "server-only";
import { all } from "./db";
import { scanHosts, currentVulns } from "./scan";
import { eolStatus, eolLookup, unmanagedHosts, isSeolPlugin, inventoryControlResults, componentMatches, type Component, type HostRef, type EolStatus } from "./inventory-core";
import { mergeSeen, hardwareCoverage, coverageSummary, type SeenHost } from "./inventory-coverage-core";
import { CATALOG } from "./integ-catalog-core";
export * from "./inventory-core";
export * from "./inventory-coverage-core";

const ENDPOINT_PRODUCTS = CATALOG.filter((p) => p.category === "Endpoint protection and visibility").map((p) => p.key);

/**
 * Every host seen for a system: current ACAS/Nessus scans on the Scans tab, plus integration assets (hosts) from any
 * connector, with the latest vulnerability-scan, configuration-check and endpoint-agent dates. The same host reported by
 * several tools is merged.
 */
export function seenHosts(systemId: number): SeenHost[] {
  const scans: SeenHost[] = scanHosts(systemId).map((h) => ({ key: h.host_key, ip: h.ip, fqdn: h.fqdn, netbios: h.netbios, name: h.name, os: h.os, component_id: h.component_id,
    via: ["ACAS scans"], vuln: h.scan_end, config: null, endpoint: null, credentialed: !!h.credentialed }));
  const agentLike = ENDPOINT_PRODUCTS.map(() => "x.value LIKE ?").join(" OR ") || "0";
  const integ = all<{ id: number; name: string; hostname: string | null; fqdn: string | null; ip: string | null; os: string | null; sources: string | null; vuln: string | null; config: string | null; endpoint: string | null }>(
    `SELECT a.id, a.name, a.hostname, a.fqdn, a.ip, a.os,
       (SELECT group_concat(DISTINCT c.name) FROM integ_connectors c WHERE c.impl != 'analyst' AND (instr(',' || COALESCE(a.seen_by, '') || ',', ',' || c.id || ',') > 0
         OR EXISTS (SELECT 1 FROM integ_obs o WHERE o.asset_id = a.id AND o.connector_id = c.id AND o.provenance != 'analyst'))) AS sources,
       (SELECT MAX(COALESCE(o.observed_at, o.last_seen, o.ingested_at)) FROM integ_obs o WHERE o.asset_id = a.id AND o.type = 'vulnerability' AND o.provenance != 'analyst') AS vuln,
       (SELECT MAX(COALESCE(o.observed_at, o.last_seen, o.ingested_at)) FROM integ_obs o WHERE o.asset_id = a.id AND o.type = 'configuration' AND o.provenance != 'analyst') AS config,
       (SELECT MAX(x.last_seen) FROM integ_asset_ids x WHERE x.asset_id = a.id AND x.kind = 'agent' AND (${agentLike})) AS endpoint
     FROM integ_assets a WHERE a.system_id = ? AND a.kind = 'host' AND a.merged_into IS NULL`, ...ENDPOINT_PRODUCTS.map((k) => `${k}:%`), systemId)
    .map((a) => ({ key: a.fqdn || a.hostname || a.ip || a.name, ip: a.ip ?? "", fqdn: a.fqdn ?? "", netbios: "", name: a.hostname ?? (a.name === a.ip ? "" : a.name), os: a.os ?? "", component_id: null,
      via: a.sources ? a.sources.split(",") : ["Integrations (source not recorded)"], vuln: a.vuln, config: a.config, endpoint: a.endpoint, credentialed: null }));
  return mergeSeen([...scans, ...integ]);
}

/** Hardware coverage by tool kind, for the inventory page. */
export function inventoryCoverage(systemId: number, staleDays: number) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = hardwareCoverage(components(systemId), seenHosts(systemId), today, staleDays);
  return { rows, summary: coverageSummary(rows) };
}

export const components = (systemId: number) => all<Component>(
  "SELECT * FROM components WHERE system_id = ? ORDER BY CASE kind WHEN 'Hardware' THEN 0 WHEN 'Software' THEN 1 ELSE 2 END, lower(name), id", systemId);

export function inventoryPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const comps = components(systemId);
  const hosts = seenHosts(systemId);
  const seol = currentVulns(systemId).filter((v) => isSeolPlugin(v.plugin_name)).map((v) => ({ host: v.host_key, plugin: `${v.plugin_id} ${v.plugin_name}` }));
  const status = new Map<number, EolStatus>(comps.map((c) => [c.id, eolStatus(c, today)]));
  // Reference dates the user could apply: components without a date whose OS or product is in the table.
  const suggest = new Map(comps.filter((c) => !c.eol_date).map((c) => [c.id, eolLookup(c)] as const).filter((x): x is [number, { product: string; eol: string }] => !!x[1]));
  const unmanaged = unmanagedHosts(comps, hosts);
  const count = (s: EolStatus) => [...status.values()].filter((x) => x === s).length;
  return {
    comps, hosts, seol, status, suggest, unmanaged, today,
    summary: {
      hw: comps.filter((c) => c.kind === "Hardware").length, sw: comps.filter((c) => c.kind === "Software").length, other: comps.filter((c) => c.kind !== "Hardware" && c.kind !== "Software").length,
      unsupported: count("Unsupported"), exception: count("Exception"), soon: count("Ending soon"),
      unknown: comps.filter((c) => (c.kind === "Hardware" || c.kind === "Software") && status.get(c.id) === "Unknown").length,
      unmanaged: unmanaged.length, scanned: hosts.length, seolHosts: new Set(seol.map((x) => x.host)).size, suggest: suggest.size,
    },
  };
}

export function inventoryResults(systemId: number) {
  const p = inventoryPicture(systemId);
  if (!p.comps.length && !p.hosts.length) return [];
  const res = inventoryControlResults({ comps: p.comps, hosts: p.hosts, seol: p.seol, today: p.today });
  // Coverage is evidence for the assessor, not a pass/fail rule: tool coverage thresholds are set by the organization.
  const cov = coverageSummary(hardwareCoverage(p.comps, p.hosts, p.today, 30));
  const hw = p.comps.filter((c) => c.kind === "Hardware").length;
  const cm8 = res.find((r) => r.control === "cm-8");
  if (cm8 && hw) cm8.evidence += ` Tool coverage of ${hw} hardware component(s) in the last 30 days: vulnerability scan ${cov.vuln.current}, configuration check ${cov.config.current}, endpoint agent ${cov.endpoint.current}; never seen by any tool: ${p.comps.filter((c) => c.kind === "Hardware" && !p.hosts.some((h) => componentMatches(c, h))).length}.`;
  return res;
}
