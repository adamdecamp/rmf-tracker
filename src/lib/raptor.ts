import "server-only";
import { all, get } from "./db";
import { controlEvidence, evaluateUser, type RaptorPayload, type UserEval } from "./raptor-core";
export * from "./raptor-core";

export type RaptorImport = {
  id: number; system_id: number; raptor_system_id: string; raptor_system_name: string; organization: string; generated_at: string;
  app_version: string; rule_set: string; sha256: string; encrypted: number; users_total: number; users_active: number; users_compliant: number;
  imported_by: number | null; imported_at: string; payload: string;
};

export const raptorImports = (systemId: number) =>
  all<Omit<RaptorImport, "payload">>(
    "SELECT id, system_id, raptor_system_id, raptor_system_name, organization, generated_at, app_version, rule_set, sha256, encrypted, users_total, users_active, users_compliant, imported_by, imported_at FROM raptor_imports WHERE system_id = ? ORDER BY generated_at DESC",
    systemId,
  );

/** The newest snapshot for each RAPTOR organization linked to this system. */
export function latestSnapshots(systemId: number): (RaptorImport & { evals: UserEval[] })[] {
  const rows = all<RaptorImport>(
    `SELECT r.* FROM raptor_imports r
     WHERE r.system_id = ? AND r.generated_at = (SELECT MAX(generated_at) FROM raptor_imports x WHERE x.system_id = r.system_id AND x.raptor_system_id = r.raptor_system_id AND x.organization = r.organization)
     ORDER BY r.organization`,
    systemId,
  );
  return rows.map((r) => ({ ...r, evals: (JSON.parse(r.payload) as RaptorPayload).users.map((u) => evaluateUser(u)) }));
}

export function raptorEvidence(systemId: number) {
  const snaps = latestSnapshots(systemId);
  const evals = snaps.flatMap((s) => s.evals.map((e) => ({ ...e, organization: s.organization })));
  return { snaps, evals, controls: controlEvidence(evals), oldest: snaps.reduce<string | null>((m, s) => (!m || s.generated_at < m ? s.generated_at : m), null) };
}

export const raptorImport = (id: number) => get<RaptorImport>("SELECT * FROM raptor_imports WHERE id = ?", id);
