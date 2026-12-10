import "server-only";
import { all } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { ownerSummary, type OwnRow } from "./ownership-core";

const OWNER = (t: string) => `u.display_name AS owner, u.active AS owner_active,
  (SELECT COUNT(*) FROM effective_roles r WHERE r.user_id = ${t}.owner_id AND r.system_id = ${t}.system_id AND r.role <> 'VIEW') AS owner_roles`;

/** Open POA&M items that have an owner or are rated High or Very High, on live systems ("" for all systems). */
export const ownPoamRows = (systemId?: number) => all<OwnRow & { system_id: number }>(
  `SELECT p.system_id, CAST(p.id AS TEXT) AS key, '#' || p.id || ' ' || substr(p.weakness, 1, 60) AS label, p.severity, p.owner_id, ${OWNER("p")}
   FROM poam_items p JOIN systems s ON s.id = p.system_id LEFT JOIN users u ON u.id = p.owner_id
   WHERE p.status IN ('Open', 'Ongoing') AND (p.owner_id IS NOT NULL OR p.severity IN ('High', 'Very High')) AND s.disposed_at IS NULL ${systemId ? "AND p.system_id = ?" : ""}
   ORDER BY p.id`, ...(systemId ? [systemId] : []));

/** Selected controls with a named owner, on live systems. */
export const ownControlRows = (systemId?: number) => all<OwnRow & { system_id: number }>(
  `SELECT sc.system_id, sc.control_id AS key, c.label, NULL AS severity, sc.owner_id, ${OWNER("sc")}
   FROM system_controls sc JOIN controls c ON c.id = sc.control_id JOIN systems s ON s.id = sc.system_id JOIN users u ON u.id = sc.owner_id
   WHERE sc.included = 1 AND sc.owner_id IS NOT NULL AND s.disposed_at IS NULL ${systemId ? "AND sc.system_id = ?" : ""}
   ORDER BY c.family_id, c.sort_id`, ...(systemId ? [systemId] : []));

export const ownerPicture = (systemId: number) => ownerSummary(
  perSystem("ownPoamRows", systemId, () => ownPoamRows(systemId), () => bySystemId(ownPoamRows()), []),
  perSystem("ownControlRows", systemId, () => ownControlRows(systemId), () => bySystemId(ownControlRows()), []));
