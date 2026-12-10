import "server-only";
import { all, get } from "./db";
import { systemRows } from "./org-batch";
import { controlEvidence, evaluateSnapshot, type AuditPayload, type UserEval } from "./audit-status-core";
export * from "./audit-status-core";

export type AuditImport = {
  id: number; system_id: number; audit_system_id: string; audit_system_name: string; organization: string; generated_at: string;
  app_version: string; rule_set: string; sha256: string; encrypted: number; users_total: number; users_active: number; users_compliant: number;
  imported_by: number | null; imported_at: string; payload: string;
};

export const auditImports = (systemId: number) =>
  all<Omit<AuditImport, "payload">>(
    "SELECT id, system_id, audit_system_id, audit_system_name, organization, generated_at, app_version, rule_set, sha256, encrypted, users_total, users_active, users_compliant, imported_by, imported_at FROM audit_imports WHERE system_id = ? ORDER BY generated_at DESC",
    systemId,
  );

/** The newest snapshot for each A.U.D.I.T. organization linked to this system. */
export function latestSnapshots(systemId: number): (AuditImport & { evals: UserEval[] })[] {
  const rows = systemRows<AuditImport>("latestSnapshots", systemId, "r.system_id", (where, by) =>
    `SELECT r.* FROM audit_imports r
     WHERE ${where} AND r.generated_at = (SELECT MAX(generated_at) FROM audit_imports x WHERE x.system_id = r.system_id AND x.audit_system_id = r.audit_system_id AND x.organization = r.organization)
     ORDER BY ${by}r.organization`);
  return rows.map((r) => ({ ...r, evals: evaluateSnapshot(JSON.parse(r.payload) as AuditPayload) }));
}

export function auditEvidence(systemId: number) {
  const snaps = latestSnapshots(systemId);
  const evals = snaps.flatMap((s) => s.evals.map((e) => ({ ...e, organization: s.organization })));
  return { snaps, evals, controls: controlEvidence(evals), oldest: snaps.reduce<string | null>((m, s) => (!m || s.generated_at < m ? s.generated_at : m), null) };
}

export const auditImport = (id: number) => get<AuditImport>("SELECT * FROM audit_imports WHERE id = ?", id);
