import "server-only";
import { get } from "./db";

/**
 * The open POA&M item a generator made earlier for one record, found by the exact start of its weakness text (such as
 * "Interconnection NIPR_A:"). Exact and case-sensitive on purpose: with LIKE, an underscore or percent sign in a record's
 * name matched other names (NIPR_A also matched NIPR-A), and case was ignored, so one record's item was overwritten with
 * another's.
 */
export function openPoamByPrefix(systemId: number, source: string, prefix: string) {
  return get<{ id: number }>("SELECT id FROM poam_items WHERE system_id = ? AND source = ? AND substr(weakness, 1, length(?)) = ? AND status IN ('Open','Ongoing') ORDER BY id LIMIT 1",
    systemId, source, prefix, prefix);
}
