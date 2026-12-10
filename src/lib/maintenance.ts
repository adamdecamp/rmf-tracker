import "server-only";
import { all } from "./db";
import { systemRows } from "./org-batch";
import { maintenanceSummary, type MaintRecord, type RosterEntry } from "./maint-core";
export * from "./maint-core";

export type MaintRow = MaintRecord & { component_name: string | null; artifact_title: string | null; sanitization_serial: string | null; sanitization_on: string | null; created_by_name: string | null; created_at: string };

/** The system's maintenance records, newest first. */
export const maintenanceRecords = (systemId: number) => systemRows<MaintRow>("maintenanceRecords", systemId, "m.system_id", (where, by) =>
  `SELECT m.*, c.name AS component_name, a.title AS artifact_title, ms.serial AS sanitization_serial, ms.performed_on AS sanitization_on, u.display_name AS created_by_name FROM maintenance_records m
   LEFT JOIN components c ON c.id = m.component_id AND c.system_id = m.system_id LEFT JOIN artifacts a ON a.id = m.artifact_id AND a.system_id = m.system_id
   LEFT JOIN media_sanitization ms ON ms.id = m.sanitization_id AND ms.system_id = m.system_id
   LEFT JOIN users u ON u.id = m.created_by WHERE ${where} ORDER BY ${by}m.performed_on DESC, m.id DESC`);

/** The authorized maintenance organizations and personnel (MA-5a), people before whole organizations. */
export const maintenanceRoster = (systemId: number) => systemRows<RosterEntry>("maintenanceRoster", systemId, "system_id", (where, by) =>
  `SELECT id, name, organization, access, unescorted, authorized_until, notes${by ? ", system_id" : ""} FROM maintenance_personnel WHERE ${where} ORDER BY ${by}name = '', lower(name), lower(organization)`, true);

export function maintenancePicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const list = maintenanceRecords(systemId), roster = maintenanceRoster(systemId);
  return { list, roster, today, summary: maintenanceSummary(list, today, roster) };
}
