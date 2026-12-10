import "server-only";
import { all } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { msSummary, type MsRow } from "./poam-ms-core";

/** Milestones not yet complete on open or ongoing POA&M items of live systems ("" for all systems). */
export const msRowsAll = (systemId?: number) => all<MsRow & { system_id: number }>(
  `SELECT p.system_id, m.poam_id, p.weakness, m.due_date, m.status, p.status AS item_status, p.scheduled_completion
   FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id JOIN systems s ON s.id = p.system_id
   WHERE p.status IN ('Open', 'Ongoing') AND m.status <> 'Complete' AND s.disposed_at IS NULL ${systemId ? "AND p.system_id = ?" : ""}
   ORDER BY m.due_date, m.id`, ...(systemId ? [systemId] : []));

export const msPicture = (systemId: number, today = new Date().toISOString().slice(0, 10)) =>
  msSummary(perSystem("msRows", systemId, () => msRowsAll(systemId), () => bySystemId(msRowsAll()), []), today);
