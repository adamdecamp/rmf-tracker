import "server-only";
import { systemRows } from "./org-batch";
import { sanitizationSummary, type SanitizationRecord } from "./sanitize-core";
export * from "./sanitize-core";

export type SanitizationRow = SanitizationRecord & { component_name: string | null; artifact_title: string | null; created_by_name: string | null; created_at: string };

/** The system's media sanitization records, newest first. */
export const sanitizationRecords = (systemId: number) => systemRows<SanitizationRow>("sanitizationRecords", systemId, "m.system_id", (where, by) =>
  `SELECT m.*, c.name AS component_name, a.title AS artifact_title, u.display_name AS created_by_name FROM media_sanitization m
   LEFT JOIN components c ON c.id = m.component_id AND c.system_id = m.system_id LEFT JOIN artifacts a ON a.id = m.artifact_id AND a.system_id = m.system_id
   LEFT JOIN users u ON u.id = m.created_by WHERE ${where} ORDER BY ${by}m.performed_on DESC, m.id DESC`);

export function sanitizationPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const list = sanitizationRecords(systemId);
  return { list, today, summary: sanitizationSummary(list, today) };
}
