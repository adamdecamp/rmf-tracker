import "server-only";
import { all } from "./db";
import { systemRows } from "./org-batch";
import { scanHosts } from "./scan";
import { ppsmControlResults, ppsmOf, ppsmOrder, type PpsEntry, type OpenPort } from "./ppsm-core";
import { visibleSystemIds, type User } from "./auth";
import { registration } from "./registration";
export * from "./ppsm-core";

export const ppsEntries = (systemId: number, includeRemoved = true) => systemRows<PpsEntry & { updated_at: string }>(`ppsEntries:${includeRemoved}`, systemId, "system_id", (where, by) =>
  `SELECT * FROM ppsm_entries WHERE ${where} ${includeRemoved ? "" : "AND status <> 'Removed'"}
   ORDER BY ${by}status = 'Removed', CASE protocol WHEN 'TCP' THEN 0 WHEN 'UDP' THEN 1 ELSE 2 END, protocol, port_low, port_high, id`);

/** Current scan hosts that carry port data (scans imported before PPSM support have none). */
export function scannedPorts(systemId: number) {
  const hosts = scanHosts(systemId);
  return {
    hosts: hosts.filter((h) => h.ports != null).map((h) => ({ key: h.host_key, ports: JSON.parse(h.ports!) as OpenPort[] })),
    withoutPorts: hosts.filter((h) => h.ports == null).length,
  };
}

export function ppsmPicture(systemId: number) {
  const entries = ppsEntries(systemId);
  const scan = scannedPorts(systemId);
  return { entries, scan, ...ppsmOf(entries, scan, registration(systemId)) };
}

/** Every system's registry compared with its current scans, read in three queries: a lookup by system id that gives what ppsmPicture(id).summary gives. */
export function ppsmSummaries() {
  const entries = new Map<number, PpsEntry[]>(), scans = new Map<number, { hosts: { key: string; ports: OpenPort[] }[]; withoutPorts: number }>();
  for (const e of all<PpsEntry & { system_id: number }>("SELECT * FROM ppsm_entries")) { const xs = entries.get(e.system_id); if (xs) xs.push(e); else entries.set(e.system_id, [e]); }
  for (const h of all<{ system_id: number; host_key: string; ports: string | null }>("SELECT system_id, host_key, ports FROM scan_hosts WHERE superseded = 0")) {
    let s = scans.get(h.system_id); if (!s) scans.set(h.system_id, s = { hosts: [], withoutPorts: 0 });
    if (h.ports == null) s.withoutPorts++; else s.hosts.push({ key: h.host_key, ports: JSON.parse(h.ports) as OpenPort[] });
  }
  const regs = new Map(all<{ system_id: number; networks: string; classification: string }>("SELECT system_id, networks, classification FROM registrations").map((r) => {
    let networks: string[] = [];
    try { networks = JSON.parse(r.networks); } catch { /* as registration() does: keep empty */ }
    return [r.system_id, { networks, classification: r.classification }];
  }));
  return (systemId: number) => ppsmOf(entries.get(systemId) ?? [], scans.get(systemId) ?? { hosts: [], withoutPorts: 0 }, regs.get(systemId) ?? { networks: [], classification: "" }).summary;
}

/**
 * Every live system the user can see, with its registry compared with its current scans as its PPSM tab compares them,
 * in four queries.
 */
export function ppsmAcross(u: User) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const sumOf = ppsmSummaries();
  return systems.map((s) => ({ s, sum: sumOf(s.id) }))
    .sort((a, b) => ppsmOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

/** CM-7 result from the registry and current scans; empty when there is nothing to judge. */
export function ppsmResults(systemId: number) {
  const p = ppsmPicture(systemId);
  if (!p.summary.active && !p.summary.scanned) return [];
  return ppsmControlResults(p.entries, p.cmp, p.summary.scanned);
}
