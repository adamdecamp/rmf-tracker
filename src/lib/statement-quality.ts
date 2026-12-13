import "server-only";
// Implementation statement quality (statement-quality-core.ts) for a system's own controls.
import { q } from "./db";
import { statementText, type Param, type StatementItem } from "./catalog";
import { checkAll, type Finding, type Row } from "./statement-quality-core";

/** Findings for the system's selected controls that it implements itself (fully inherited controls are the provider's). */
export async function statementQuality(systemId: number): Promise<{ checked: number; findings: Finding[] }> {
  const raw = await q.all<{ control_id: string; label: string; impl_statement: string; impl_status: string; responsible_role: string; tailoring_justification: string; statement: string; params: string }>(
    `SELECT sc.control_id, c.label, sc.impl_statement, sc.impl_status, sc.responsible_role, sc.tailoring_justification, c.statement, c.params
     FROM system_controls sc JOIN controls c ON c.id = sc.control_id
     WHERE sc.system_id = ? AND sc.included = 1 AND sc.control_type <> 'Common' AND sc.inherited_from IS NULL AND sc.provider_id IS NULL
     ORDER BY c.sort_id`, systemId);
  const rows: Row[] = raw.map((r) => {
    let controlText = "";
    try { controlText = statementText(JSON.parse(r.statement || "null") as StatementItem | null, JSON.parse(r.params || "[]") as Param[]); } catch { /* a malformed catalog entry checks without the control text */ }
    return { control_id: r.control_id, label: r.label, statement: r.impl_statement, status: r.impl_status, controlText, responsibleRole: r.responsible_role, justification: r.tailoring_justification };
  });
  return { checked: rows.length, findings: checkAll(rows) };
}
