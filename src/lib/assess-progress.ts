import "server-only";
import { all } from "./db";
import { progressSummary, type AssessRow } from "./assess-progress-core";

/** Assessments on live systems with their scope size and how much of it has a whole-control result ("" for all systems). */
export function assessRowsAll(systemId?: number): (AssessRow & { system_id: number })[] {
  const as = all<{ id: number; system_id: number; name: string; status: string; start_date: string | null; end_date: string | null; control_ids: string }>(
    `SELECT a.id, a.system_id, a.name, a.status, a.start_date, a.end_date, a.control_ids FROM assessments a JOIN systems s ON s.id = a.system_id
     WHERE s.disposed_at IS NULL ${systemId ? "AND a.system_id = ?" : ""} ORDER BY a.id`, ...(systemId ? [systemId] : []));
  if (!as.length) return [];
  const done = new Map<number, Set<string>>();
  for (const r of all<{ assessment_id: number; control_id: string }>(
    `SELECT DISTINCT r.assessment_id, r.control_id FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id
     WHERE r.objective_id = '' ${systemId ? "AND a.system_id = ?" : ""}`, ...(systemId ? [systemId] : []))) {
    const s = done.get(r.assessment_id) ?? new Set<string>(); s.add(r.control_id); done.set(r.assessment_id, s);
  }
  return as.map(({ control_ids, ...a }) => {
    let ids: string[] = [];
    try { ids = JSON.parse(control_ids || "[]"); } catch { ids = []; }
    const got = done.get(a.id) ?? new Set<string>();
    return { ...a, scope: ids.length, results: ids.filter((c) => got.has(c)).length };
  });
}

export const assessProgressPicture = (systemId: number, today = new Date().toISOString().slice(0, 10)) => progressSummary(assessRowsAll(systemId), today);
