import "server-only";
import { all } from "./db";
import { visibleSystemIds, type User } from "./auth";
import { systemIdsUnder } from "./orgs";
import type { Item } from "./poam-org-core";
export * from "./poam-org-core";

/** Every POA&M item on live systems the user can see, optionally within one organization unit. */
export function orgPoamItems(u: User, unit: number | null): Item[] {
  const ids = visibleSystemIds(u);
  const under = unit ? systemIdsUnder(unit) : null;
  return all<Item>(`SELECT p.id, p.system_id, s.name AS system, s.acronym, c.label AS control, p.weakness, p.severity, p.status, p.source, p.poc, p.scheduled_completion, p.created_at, p.completed_at, p.acceptance_expires,
      (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id) AS milestones,
      (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id AND m.status = 'Complete') AS milestones_done,
      (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id AND m.status <> 'Complete' AND m.due_date IS NOT NULL AND substr(m.due_date, 1, 10) < date('now')) AS milestones_overdue
    FROM poam_items p JOIN systems s ON s.id = p.system_id LEFT JOIN controls c ON c.id = p.control_id
    WHERE s.disposed_at IS NULL`).filter((i) => (ids === "all" || ids.includes(i.system_id)) && (!under || under.has(i.system_id)));
}

export const sources = (items: Item[]) => [...new Set(items.map((i) => i.source))].sort();
