import "server-only";
// The boundary diagram's facts (boundary-diagram-core.ts), read from the system's records.
import { q, getSetting } from "./db";
import { scene, type Input, type Scene } from "./boundary-diagram-core";

export async function diagramInput(systemId: number): Promise<Input | null> {
  const sys = await q.get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", systemId);
  if (!sys) return null;
  const reg = await q.get<{ classification: string; networks: string }>("SELECT classification, networks FROM registrations WHERE system_id = ?", systemId);
  let networks: string[] = [];
  try { networks = (JSON.parse(reg?.networks || "[]") as unknown[]).map(String).filter(Boolean); } catch { /* left empty */ }
  const [components, interconnections, ports, providers] = await Promise.all([
    q.all<Input["components"][number]>("SELECT name, kind, ip_or_fqdn, os, version, vendor, location, public_facing FROM components WHERE system_id = ? AND kind <> 'Interconnection' ORDER BY kind, name", systemId),
    q.all<Input["interconnections"][number]>("SELECT name, partner_system, partner_org, direction, method, ports, data_types, classification, cds, status, pii_shared FROM interconnections WHERE system_id = ? ORDER BY name", systemId),
    q.all<Input["ports"][number]>("SELECT port_low, port_high, protocol, service, direction, boundary, remote, status FROM ppsm_entries WHERE system_id = ? ORDER BY port_low", systemId),
    q.all<Input["providers"][number]>("SELECT name, authorization FROM external_providers WHERE system_id = ? ORDER BY name", systemId),
  ]);
  return { system: sys.name, acronym: sys.acronym, classification: reg?.classification ?? "", networks, banner: getSetting("classification_banner") || "", date: new Date().toISOString().slice(0, 10),
    components, interconnections, ports, providers };
}

export async function diagram(systemId: number): Promise<Scene | null> {
  const x = await diagramInput(systemId);
  return x ? scene(x) : null;
}
