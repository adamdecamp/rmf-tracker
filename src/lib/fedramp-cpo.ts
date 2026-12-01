import "server-only";
import { all, get, run } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { getSystem } from "./systems";
import { registration } from "./registration";
import { ocrPicture } from "./fedramp-ocr";
import { buildCpo, cpoGaps, cpoProblem, EMPTY_CPO, type CpoEntries, type CpoSystem } from "./fedramp-cpo-core";

export function cpoEntries(systemId: number): CpoEntries {
  const r = get<{ entries: string }>("SELECT entries FROM fr_cpo WHERE system_id = ?", systemId);
  try { return { ...EMPTY_CPO, ...JSON.parse(r?.entries || "{}") }; } catch { return { ...EMPTY_CPO }; }
}

export function saveCpo(u: User, systemId: number, e: CpoEntries) {
  if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to edit the Certification Package Overview.");
  const p = cpoProblem(e);
  if (p) throw new Error(p);
  run("INSERT INTO fr_cpo(system_id, entries, updated_by, updated_at) VALUES (?,?,?,datetime('now')) ON CONFLICT(system_id) DO UPDATE SET entries = excluded.entries, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
    systemId, JSON.stringify(e), u.id);
  audit(u, "Updated the FedRAMP Certification Package Overview", { system: systemId });
}

/** What RAMP holds for the overview: identification and profile, service model, next OCR date, and cloud providers. */
export function cpoSystem(systemId: number): CpoSystem {
  const s = getSystem(systemId)!, r = registration(systemId);
  return { fedrampId: r.fr_id, name: s.name, acronym: s.acronym, description: s.description ?? "", type: r.fr_type, path: r.fr_path, cls: r.fr_class, cloudModel: r.cloud_model,
    nextOcr: ocrPicture(systemId).due, providers: all<{ name: string; fedramp_id: string; authorization: string }>("SELECT name, fedramp_id, authorization FROM external_providers WHERE system_id = ? ORDER BY name", systemId)
      .map((p) => ({ name: p.name, fedrampId: p.fedramp_id, authorization: p.authorization })) };
}

export function cpoFor(systemId: number) {
  const s = cpoSystem(systemId), e = cpoEntries(systemId);
  return { s, e, json: buildCpo(s, e), gaps: cpoGaps(s, e) };
}
