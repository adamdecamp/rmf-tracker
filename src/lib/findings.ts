import "server-only";
import { all, get } from "./db";
import { systemRows } from "./org-batch";
import { findingSummary, regressions, TRACKING, type FindingRow, type ResultRow } from "./findings-core";

/** The system's own included controls assessed Other Than Satisfied, with their POA&M items' statuses ("" for all systems). */
export const findingRowsAll = (systemId?: number) => all<FindingRow & { system_id: number }>(
  `SELECT sc.system_id, sc.control_id, c.label,
     (SELECT GROUP_CONCAT(p.status) FROM poam_items p WHERE p.system_id = sc.system_id AND p.control_id = sc.control_id) AS poam
   FROM system_controls sc JOIN controls c ON c.id = sc.control_id JOIN systems s ON s.id = sc.system_id
   WHERE sc.included = 1 AND sc.control_type <> 'Common' AND sc.assess_status = 'Other Than Satisfied' AND s.disposed_at IS NULL ${systemId ? "AND sc.system_id = ?" : ""}
   ORDER BY c.family_id, c.sort_id`, ...(systemId ? [systemId] : []));

/** Whole-control Satisfied / Other Than Satisfied results on the system's included controls, oldest first. */
export const resultRows = (systemId: number) => systemRows<ResultRow>("resultRows", systemId, "a.system_id", (where, by) =>
  `SELECT ${by ? "a.system_id, " : ""}r.control_id, c.label, r.result, substr(r.assessed_at, 1, 10) AS day, a.name AS assessment, a.id AS assessment_id
   FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id JOIN controls c ON c.id = r.control_id
   JOIN system_controls sc ON sc.system_id = a.system_id AND sc.control_id = r.control_id AND sc.included = 1
   WHERE ${where} AND r.objective_id = '' AND r.result IN ('Satisfied', 'Other Than Satisfied')
   ORDER BY ${by}r.control_id, r.assessed_at, r.id`, true);

export const findingPicture = (systemId: number) => findingSummary(findingRowsAll(systemId), resultRows(systemId));

/** The same figures as findingPicture, counted in SQL, for pages that show every system's numbers and not the controls. */
export function findingCounts(systemId: number): { untracked: number; regressed: number } {
  const untracked = get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM system_controls sc WHERE sc.system_id = ? AND sc.included = 1 AND sc.control_type <> 'Common' AND sc.assess_status = 'Other Than Satisfied'
       AND NOT EXISTS (SELECT 1 FROM poam_items p WHERE p.system_id = sc.system_id AND p.control_id = sc.control_id AND p.status IN (${TRACKING.map(() => "?").join(", ")}))`, systemId, ...TRACKING)!.n;
  return { untracked, regressed: regressions(resultRows(systemId)).length };
}
