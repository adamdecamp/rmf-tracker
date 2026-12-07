import "server-only";
import { get } from "./db";
import { posture, type Posture } from "./conmon";
import { monthOf } from "./conmon-core";
import { registration, isDod } from "./registration";
import { csspStatus } from "./registration-core";
import { catoChecks, catoSummary, type CatoFacts } from "./cato-core";
export * from "./cato-core";

/** The system's cATO indicators, from its live posture (pass it when already worked out) and records. */
export function catoPicture(systemId: number, live?: Posture) {
  const sys = get<{ conmon_strategy: string }>("SELECT conmon_strategy FROM systems WHERE id = ?", systemId);
  const last = get<{ month: string; acknowledged_at: string | null }>("SELECT month, acknowledged_at FROM conmon_reports WHERE system_id = ? ORDER BY month DESC LIMIT 1", systemId);
  // Only the record and the CSSP status, not the registration checks: the ConMon page runs this for every system.
  const reg = registration(systemId);
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
  const facts: CatoFacts = {
    posture: live ?? posture(systemId),
    strategy: !!sys?.conmon_strategy.trim(),
    lastReport: last ? { month: last.month, acknowledged: !!last.acknowledged_at } : null,
    month: monthOf(new Date()),
    cssp: csspStatus(reg, new Date().toISOString().slice(0, 10)).status,
    dod: isDod(reg),
    sboms: get<{ n: number }>("SELECT COUNT(*) AS n FROM sbom_documents WHERE system_id = ?", systemId)?.n ?? 0,
    changes: get<{ n: number }>("SELECT COUNT(*) AS n FROM change_requests WHERE system_id = ? AND created_at >= ?", systemId, yearAgo)?.n ?? 0,
    maintRecords: get<{ n: number }>("SELECT COUNT(*) AS n FROM maintenance_records WHERE system_id = ?", systemId)?.n ?? 0,
  };
  const checks = catoChecks(facts);
  return { checks, summary: catoSummary(checks) };
}
