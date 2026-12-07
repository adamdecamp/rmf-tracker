import "server-only";
import { all } from "./db";
import { planSummary, PENDING, type PlanRow } from "./impl-plan-core";

const PENDING_SQL = PENDING.map((s) => `'${s}'`).join(",");

/** A system's own controls not yet implemented, with their planned dates (inherited controls are the provider's). */
export const planRows = (systemId: number) => all<PlanRow>(
  `SELECT c.label, sc.included, sc.control_type, sc.impl_status, sc.planned_date FROM system_controls sc JOIN controls c ON c.id = sc.control_id
   WHERE sc.system_id = ? AND sc.included = 1 AND sc.control_type <> 'Common' AND sc.impl_status IN (${PENDING_SQL}) ORDER BY c.family_id, c.sort_id`, systemId);

export const implPlanPicture = (systemId: number, today = new Date().toISOString().slice(0, 10)) => planSummary(planRows(systemId), today);

