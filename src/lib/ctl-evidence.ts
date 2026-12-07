import "server-only";
import { all, get } from "./db";
import { evidenceSummary, type CtlEvidenceRow } from "./ctl-evidence-core";

/** The system's own included controls assessed Satisfied, with their live artifacts and the latest result's evidence. */
export function ctlEvidenceRows(systemId: number): CtlEvidenceRow[] {
  const ctl = all<{ control_id: string; label: string }>(
    `SELECT sc.control_id, c.label FROM system_controls sc JOIN controls c ON c.id = sc.control_id
     WHERE sc.system_id = ? AND sc.included = 1 AND sc.control_type <> 'Common' AND sc.assess_status = 'Satisfied' ORDER BY c.family_id, c.sort_id`, systemId);
  if (!ctl.length) return [];
  const arts = new Map(all<{ control_id: string; n: number; overdue: number }>(
    `SELECT control_id, COUNT(*) AS n, SUM(expires_at IS NOT NULL AND substr(expires_at, 1, 10) < date('now')) AS overdue
     FROM artifacts WHERE system_id = ? AND control_id IS NOT NULL AND superseded_at IS NULL GROUP BY control_id`, systemId).map((r) => [r.control_id, r]));
  const note = new Map<string, boolean>();
  for (const r of all<{ control_id: string; evidence: string }>(
    `SELECT r.control_id, r.evidence FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id
     WHERE a.system_id = ? AND r.objective_id = '' ORDER BY r.assessed_at, r.id`, systemId)) note.set(r.control_id, !!r.evidence.trim());
  return ctl.map((c) => ({ ...c, artifacts: arts.get(c.control_id)?.n ?? 0, overdue: arts.get(c.control_id)?.overdue ?? 0, note: note.get(c.control_id) ?? false }));
}

export const ctlEvidencePicture = (systemId: number) => evidenceSummary(ctlEvidenceRows(systemId));

/** How many of the system's own Satisfied controls lack current evidence (as evidenceGap judges them), counted in SQL. */
export function ctlEvidenceGapCount(systemId: number): number {
  const live = "a.system_id = sc.system_id AND a.control_id = sc.control_id AND a.superseded_at IS NULL";
  return get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM system_controls sc WHERE sc.system_id = ? AND sc.included = 1 AND sc.control_type <> 'Common' AND sc.assess_status = 'Satisfied'
       AND NOT EXISTS (SELECT 1 FROM artifacts a WHERE ${live} AND (a.expires_at IS NULL OR substr(a.expires_at, 1, 10) >= date('now')))
       AND (EXISTS (SELECT 1 FROM artifacts a WHERE ${live})
         OR NOT COALESCE((SELECT TRIM(r.evidence) <> '' FROM assessment_results r JOIN assessments x ON x.id = r.assessment_id
              WHERE x.system_id = sc.system_id AND r.control_id = sc.control_id AND r.objective_id = '' ORDER BY r.assessed_at DESC, r.id DESC LIMIT 1), 0))`, systemId)!.n;
}
