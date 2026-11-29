import "server-only";
import { all } from "./db";
import { scanHosts } from "./scan";
import { comparePps, ppsmControlResults, registrationProblems, type PpsEntry, type OpenPort } from "./ppsm-core";
import { registration } from "./registration";
export * from "./ppsm-core";

export const ppsEntries = (systemId: number, includeRemoved = true) => all<PpsEntry & { updated_at: string }>(
  `SELECT * FROM ppsm_entries WHERE system_id = ? ${includeRemoved ? "" : "AND status <> 'Removed'"}
   ORDER BY status = 'Removed', CASE protocol WHEN 'TCP' THEN 0 WHEN 'UDP' THEN 1 ELSE 2 END, protocol, port_low, port_high, id`, systemId);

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
  const cmp = comparePps(entries, scan.hosts);
  const active = entries.filter((e) => e.status !== "Removed");
  const reg = registration(systemId);
  const problems = new Map(entries.map((e) => [e.id, registrationProblems(e, reg)]));
  return {
    entries, scan, cmp, problems,
    summary: {
      active: active.length, pending: active.filter((e) => e.status === "Pending review").length,
      red: active.filter((e) => e.cal === "Red").length, unchecked: active.filter((e) => e.cal === "Not checked").length,
      undeclared: cmp.undeclared.length, undeclaredHosts: new Set(cmp.undeclared.flatMap((o) => o.hosts)).size,
      scanned: scan.hosts.length, withoutPorts: scan.withoutPorts, mismatched: active.filter((e) => problems.get(e.id)!.length).length,
    },
  };
}

/** CM-7 result from the registry and current scans; empty when there is nothing to judge. */
export function ppsmResults(systemId: number) {
  const p = ppsmPicture(systemId);
  if (!p.summary.active && !p.summary.scanned) return [];
  return ppsmControlResults(p.entries, p.cmp, p.summary.scanned);
}
