import "server-only";
import { all, get, run, tx } from "./db";
import { audit, assertRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { planBulk, bulkProblem, type BulkChange, type BulkSet, type BulkPlan } from "./control-bulk-core";

export * from "./control-bulk-core";

/** The columns a bulk change may set, so nothing but these reaches the statement. */
const COLUMNS = ["impl_status", "responsible_role", "planned_date", "assess_frequency_days", "control_type", "inherited_from", "provider_id", "copied_from", "copied_at"] as const satisfies readonly (keyof BulkSet)[];

/** The common control providers a system's controls could be inherited from in bulk: other live providers offering at
 * least one of this system's controls as common, with how many they offer. */
export const bulkProviders = (systemId: number) => all<{ id: number; name: string; n: number }>(
  `SELECT s.id, s.name, COUNT(*) AS n FROM systems s JOIN system_controls p ON p.system_id = s.id AND p.offered_as_common = 1
     JOIN system_controls sc ON sc.system_id = ? AND sc.control_id = p.control_id
   WHERE s.is_ccp = 1 AND s.disposed_at IS NULL AND s.id <> ? GROUP BY s.id ORDER BY s.name`, systemId, systemId);

/**
 * Change several of a system's controls at once (the Controls tab). The user needs an editor role on the system. Each
 * control is held to the rules of its own page: a provider must be a live common control provider that offers the
 * control, and an inherited control's status stays the provider's. Marking as reviewed clears the copy mark of the
 * controls that carry one. Returns what was changed and what was left alone.
 */
export function bulkUpdate(u: User, systemId: number, ids: string[], change: BulkChange): BulkPlan {
  assertRole(u, systemId, EDITOR_ROLES, "document control implementation");
  if (!ids.length) throw new Error("Tick the controls to change first.");
  const problem = bulkProblem(change);
  if (problem) throw new Error(problem);
  let offered = new Set<string>();
  if (change.inherit && change.inherit !== "own") {
    const from = change.inherit.provider;
    const p = get<{ is_ccp: number; disposed_at: string | null }>("SELECT is_ccp, disposed_at FROM systems WHERE id = ?", from);
    if (from === systemId || !p?.is_ccp) throw new Error("The selected provider is not a common control provider.");
    if (p.disposed_at) throw new Error("The selected provider has been decommissioned.");
    offered = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND offered_as_common = 1", from).map((r) => r.control_id));
  }
  const rows = all<{ control_id: string; label: string; control_type: string; inherited_from: number | null; provider_id: number | null; impl_status: string; responsible_role: string; planned_date: string | null; assess_frequency_days: number; copied_from: string | null }>(
    `SELECT sc.control_id, c.label, sc.control_type, sc.inherited_from, sc.provider_id, sc.impl_status, sc.responsible_role, sc.planned_date, sc.assess_frequency_days, sc.copied_from
     FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ?`, systemId);
  const plan = planBulk(rows, ids, change, offered);
  tx(() => {
    for (const a of plan.apply) {
      const cols = COLUMNS.filter((c) => c in a.set);
      run(`UPDATE system_controls SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`, ...cols.map((c) => a.set[c] ?? null), systemId, a.control_id);
    }
  });
  if (plan.apply.length) audit(u, "Updated controls in bulk", { system: systemId, details: { change, controls: plan.apply.map((a) => a.label), skipped: plan.skipped.length } });
  return plan;
}
