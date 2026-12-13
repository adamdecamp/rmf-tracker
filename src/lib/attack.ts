import "server-only";
// The bundled ATT&CK data and the coverage of a system's controls (attack-core.ts).
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, q } from "./db";
import { coverageOf, mappingId, tally, IMPLEMENTED, TECHNIQUE_ID, type AttackData, type Coverage, type SystemControl, type TechniqueCoverage } from "./attack-core";

const FILE = path.join(APP_ROOT, "data", "attack", "enterprise-attack.json");
type G = typeof globalThis & { __attack?: { mtime: number; data: AttackData } };

export function attackData(): AttackData {
  const mtime = fs.statSync(FILE).mtimeMs;
  const g = globalThis as G;
  if (!g.__attack || g.__attack.mtime !== mtime) g.__attack = { mtime, data: JSON.parse(fs.readFileSync(FILE, "utf8")) as AttackData };
  return g.__attack.data;
}

export const techniqueById = (id: string) => attackData().techniques.find((t) => t.id === id) ?? null;

/** A system's base controls, with inherited controls taking their provider's implementation status. */
export async function systemControlsForAttack(systemId: number): Promise<SystemControl[]> {
  const rows = await q.all<{ control_id: string; included: number; impl_status: string; control_type: string; provider_status: string | null }>(
    `SELECT sc.control_id, sc.included, sc.impl_status, sc.control_type, p.impl_status AS provider_status
     FROM system_controls sc LEFT JOIN system_controls p ON p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     WHERE sc.system_id = ?`, systemId);
  return rows.filter((r) => !r.control_id.includes(".")).map((r) => ({
    id: mappingId(r.control_id), included: !!r.included,
    implemented: IMPLEMENTED.has((r.control_type === "Common" && r.provider_status) || r.impl_status),
  }));
}

/** Coverage tallies for many systems with one query, for the organization-wide page. */
export async function coverageTallies(systemIds: number[]): Promise<Map<number, Record<Coverage, number>>> {
  const want = new Set(systemIds), by = new Map<number, SystemControl[]>(systemIds.map((id) => [id, []]));
  const rows = await q.all<{ system_id: number; control_id: string; included: number; impl_status: string; control_type: string; provider_status: string | null }>(
    `SELECT sc.system_id, sc.control_id, sc.included, sc.impl_status, sc.control_type, p.impl_status AS provider_status
     FROM system_controls sc LEFT JOIN system_controls p ON p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     WHERE sc.control_id NOT LIKE '%.%'`);
  for (const r of rows) if (want.has(r.system_id)) by.get(r.system_id)!.push({
    id: mappingId(r.control_id), included: !!r.included, implemented: IMPLEMENTED.has((r.control_type === "Common" && r.provider_status) || r.impl_status) });
  const data = attackData();
  return new Map([...by].map(([id, cs]) => [id, tally(coverageOf(data, cs))]));
}

export async function systemCoverage(systemId: number): Promise<TechniqueCoverage[]> {
  return coverageOf(attackData(), await systemControlsForAttack(systemId));
}

/** ATT&CK technique ids named in imported threat intelligence (STIX bundles and feeds), with how many objects name each. */
export async function techniquesInIntel(): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const r of await q.all<{ attack_ids: string }>("SELECT attack_ids FROM ti_objects WHERE attack_ids <> '[]'")) {
    let ids: unknown;
    try { ids = JSON.parse(r.attack_ids); } catch { continue; }
    if (!Array.isArray(ids)) continue;
    for (const id of new Set(ids.filter((x): x is string => typeof x === "string" && TECHNIQUE_ID.test(x)))) m.set(id, (m.get(id) ?? 0) + 1);
  }
  return m;
}
