import "server-only";
import { all } from "./db";
import { systemRows, perSystem } from "./org-batch";
import { currentVulns } from "./scan";
import { isSeolPlugin, inventoryControlResults, componentMatches, summarizeInventory, inventoryOrder, unmanagedHosts, type Component } from "./inventory-core";
import { visibleSystemIds, type User } from "./auth";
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
export const seenHosts = (systemId: number): SeenHost[] => perSystem("seenHosts", systemId, () => seenHostsBy(systemId).get(systemId) ?? [], () => seenHostsBy(), []);

/** Hosts seen, by system: one system's, or (with no id) every system's, in the same two queries. */
function seenHostsBy(systemId?: number): Map<number, SeenHost[]> {
  const one = systemId != null, by = new Map<number, SeenHost[]>();
  const add = (sid: number, h: SeenHost) => { const xs = by.get(sid); if (xs) xs.push(h); else by.set(sid, [h]); };
  for (const h of all<{ system_id: number; host_key: string; ip: string; fqdn: string; netbios: string; name: string; os: string; component_id: number | null; scan_end: string | null; credentialed: number }>(
    `SELECT h.system_id, h.host_key, h.ip, h.fqdn, h.netbios, h.name, h.os, h.component_id, h.scan_end, h.credentialed FROM scan_hosts h JOIN scan_imports i ON i.id = h.import_id
     WHERE ${one ? "h.system_id = ? AND " : ""}h.superseded = 0 ORDER BY h.host_key, h.scan_end DESC`, ...(one ? [systemId] : [])))
    add(h.system_id, { key: h.host_key, ip: h.ip, fqdn: h.fqdn, netbios: h.netbios, name: h.name, os: h.os, component_id: h.component_id, via: ["ACAS scans"], vuln: h.scan_end, config: null, endpoint: null, credentialed: !!h.credentialed });
  const agentLike = ENDPOINT_PRODUCTS.map(() => "x.value LIKE ?").join(" OR ") || "0";
  for (const a of all<{ system_id: number; id: number; name: string; hostname: string | null; fqdn: string | null; ip: string | null; os: string | null; sources: string | null; vuln: string | null; config: string | null; endpoint: string | null }>(
    `SELECT a.system_id, a.id, a.name, a.hostname, a.fqdn, a.ip, a.os,
       (SELECT group_concat(DISTINCT c.name) FROM integ_connectors c WHERE c.impl != 'analyst' AND (instr(',' || COALESCE(a.seen_by, '') || ',', ',' || c.id || ',') > 0
         OR EXISTS (SELECT 1 FROM integ_obs o WHERE o.asset_id = a.id AND o.connector_id = c.id AND o.provenance != 'analyst'))) AS sources,
       (SELECT MAX(COALESCE(o.observed_at, o.last_seen, o.ingested_at)) FROM integ_obs o WHERE o.asset_id = a.id AND o.type = 'vulnerability' AND o.provenance != 'analyst') AS vuln,
       (SELECT MAX(COALESCE(o.observed_at, o.last_seen, o.ingested_at)) FROM integ_obs o WHERE o.asset_id = a.id AND o.type = 'configuration' AND o.provenance != 'analyst') AS config,
       (SELECT MAX(x.last_seen) FROM integ_asset_ids x WHERE x.asset_id = a.id AND x.kind = 'agent' AND (${agentLike})) AS endpoint
     FROM integ_assets a WHERE ${one ? "a.system_id = ?" : "a.system_id IS NOT NULL"} AND a.kind = 'host' AND a.merged_into IS NULL ORDER BY a.id`, ...ENDPOINT_PRODUCTS.map((k) => `${k}:%`), ...(one ? [systemId] : [])))
    add(a.system_id, { key: a.fqdn || a.hostname || a.ip || a.name, ip: a.ip ?? "", fqdn: a.fqdn ?? "", netbios: "", name: a.hostname ?? (a.name === a.ip ? "" : a.name), os: a.os ?? "", component_id: null,
      via: a.sources ? a.sources.split(",") : ["Integrations (source not recorded)"], vuln: a.vuln, config: a.config, endpoint: a.endpoint, credentialed: null });
  for (const [sid, xs] of by) by.set(sid, mergeSeen(xs));
  return by;
}

/** Hardware coverage by tool kind, for the inventory page. */
export function inventoryCoverage(systemId: number, staleDays: number) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = hardwareCoverage(components(systemId), seenHosts(systemId), today, staleDays);
  return { rows, summary: coverageSummary(rows) };
}

const COMPONENT_ORDER = "CASE kind WHEN 'Hardware' THEN 0 WHEN 'Software' THEN 1 ELSE 2 END, lower(name), id";
export const components = (systemId: number) => systemRows<Component>("components", systemId, "system_id", (where, by) => `SELECT * FROM components WHERE ${where} ORDER BY ${by}${COMPONENT_ORDER}`);

export function inventoryPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const comps = components(systemId);
  const hosts = seenHosts(systemId);
  const seol = currentVulns(systemId).filter((v) => isSeolPlugin(v.plugin_name)).map((v) => ({ host: v.host_key, plugin: `${v.plugin_id} ${v.plugin_name}` }));
  return { comps, hosts, seol, today, ...summarizeInventory(comps, hosts, seol, today) };
}

/**
 * Every live system the user can see, with its inventory summed as its Inventory tab sums it, in five queries: systems,
 * components, scanned hosts, integration hosts and the scan findings that name unsupported software.
 */
export function inventoryAcross(u: User) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const sumOf = inventorySummaries();
  return systems.map((s) => ({ s, sum: sumOf(s.id) })).sort((a, b) => inventoryOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

/** Every system's inventory summary, read in four queries: a lookup by system id that gives what inventoryPicture(id).summary gives. */
export function inventorySummaries() {
  const today = new Date().toISOString().slice(0, 10);
  const comps = new Map<number, Component[]>(), seol = new Map<number, { host: string; plugin: string }[]>();
  for (const c of all<Component & { system_id: number }>(`SELECT * FROM components ORDER BY system_id, ${COMPONENT_ORDER}`)) { const xs = comps.get(c.system_id); if (xs) xs.push(c); else comps.set(c.system_id, [c]); }
  // LIKE narrows the findings to plugin names that could match; isSeolPlugin decides, as on the tab.
  for (const v of all<{ system_id: number; host_key: string; plugin_id: number; plugin_name: string }>(
    `SELECT h.system_id, h.host_key, f.plugin_id, f.plugin_name FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id WHERE h.superseded = 0
     AND (f.plugin_name LIKE '%unsupported%' OR f.plugin_name LIKE '%end_of_life%' OR f.plugin_name LIKE '%end_of_support%' OR f.plugin_name LIKE '%seol%' OR f.plugin_name LIKE '%no longer supported%')`)) {
    if (!isSeolPlugin(v.plugin_name)) continue;
    const x = { host: v.host_key, plugin: `${v.plugin_id} ${v.plugin_name}` }, xs = seol.get(v.system_id); if (xs) xs.push(x); else seol.set(v.system_id, [x]);
  }
  const hosts = seenHostsBy();
  return (systemId: number) => summarizeInventory(comps.get(systemId) ?? [], hosts.get(systemId) ?? [], seol.get(systemId) ?? [], today).summary;
}

/**
 * Every system's count of hosts seen by a scan or a connector but not in its inventory, as inventoryPicture(id).unmanaged
 * counts them, from three queries and without reading scan findings.
 */
export function unmanagedCounts() {
  const comps = new Map<number, Component[]>();
  for (const c of all<Component & { system_id: number }>("SELECT * FROM components")) { const xs = comps.get(c.system_id); if (xs) xs.push(c); else comps.set(c.system_id, [c]); }
  const hosts = seenHostsBy();
  return (systemId: number) => { const h = hosts.get(systemId); return h ? unmanagedHosts(comps.get(systemId) ?? [], h).length : 0; };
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
