import "server-only";
import { all } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { inheritSummary, inheritState, type InheritRow, type InheritState } from "./inherit-core";

const PROVIDER_COLS = `p.included AS p_included, p.offered_as_common AS p_offered, p.impl_status AS p_impl, p.assess_status AS p_assess, p.last_assessed AS p_last_assessed, p.assess_frequency_days AS p_freq`;

/** Every system's controls inherited from an internal common control provider, with the provider's side ("" for all systems). */
export const inheritRowsAll = (systemId?: number) => all<InheritRow & { system_id: number; control_id: string }>(
  `SELECT sc.system_id, sc.control_id, c.label, ps.name AS provider, ${PROVIDER_COLS}
   FROM system_controls sc JOIN controls c ON c.id = sc.control_id JOIN systems ps ON ps.id = sc.inherited_from JOIN systems s ON s.id = sc.system_id
   LEFT JOIN system_controls p ON p.system_id = sc.inherited_from AND p.control_id = sc.control_id
   WHERE sc.included = 1 AND sc.control_type = 'Common' AND s.disposed_at IS NULL ${systemId ? "AND sc.system_id = ?" : ""}
   ORDER BY c.family_id, c.sort_id`, ...(systemId ? [systemId] : []));

export const inheritPicture = (systemId: number, today = new Date().toISOString().slice(0, 10)) =>
  inheritSummary(perSystem("inheritRows", systemId, () => inheritRowsAll(systemId), () => bySystemId(inheritRowsAll()), []), today);

/** For a common control provider: the systems inheriting from it, and each of its controls they inherit with how many
 * systems and any problem on its side (including controls still inherited after the offer was withdrawn). */
export function consumersOf(providerId: number, today = new Date().toISOString().slice(0, 10)) {
  const rows = all<InheritRow & { control_id: string; consumer_id: number }>(
    `SELECT sc.control_id, sc.system_id AS consumer_id, c.label, '' AS provider, ${PROVIDER_COLS}
     FROM system_controls sc JOIN controls c ON c.id = sc.control_id JOIN systems s ON s.id = sc.system_id
     LEFT JOIN system_controls p ON p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     WHERE sc.inherited_from = ? AND sc.included = 1 AND sc.control_type = 'Common' AND s.disposed_at IS NULL ORDER BY c.family_id, c.sort_id`, providerId);
  const byControl = new Map<string, { control_id: string; label: string; systems: number; state: InheritState | null }>();
  for (const r of rows) {
    const x = byControl.get(r.control_id) ?? { control_id: r.control_id, label: r.label, systems: 0, state: inheritState(r, today) };
    x.systems++; byControl.set(r.control_id, x);
  }
  const controls = [...byControl.values()];
  return { systems: new Set(rows.map((r) => r.consumer_id)).size, inheritances: rows.length, controls, problems: controls.filter((c) => c.state) };
}
