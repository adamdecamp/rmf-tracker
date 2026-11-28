import "server-only";
import { all } from "./db";
import { scanHosts, currentVulns } from "./scan";
import { eolStatus, eolLookup, unmanagedHosts, isSeolPlugin, inventoryControlResults, type Component, type HostRef, type EolStatus } from "./inventory-core";
export * from "./inventory-core";

export const components = (systemId: number) => all<Component>(
  "SELECT * FROM components WHERE system_id = ? ORDER BY CASE kind WHEN 'Hardware' THEN 0 WHEN 'Software' THEN 1 ELSE 2 END, lower(name), id", systemId);

export function inventoryPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const comps = components(systemId);
  const hosts: HostRef[] = scanHosts(systemId).map((h) => ({ key: h.host_key, ip: h.ip, fqdn: h.fqdn, netbios: h.netbios, name: h.name, os: h.os, component_id: h.component_id }));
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
  return inventoryControlResults({ comps: p.comps, hosts: p.hosts, seol: p.seol, today: p.today });
}
