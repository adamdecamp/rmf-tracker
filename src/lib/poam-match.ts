import "server-only";
import { get } from "./db";

/**
 * The open POA&M item a generator made earlier for one named record, whose weakness reads "<kind> <name>: <issue>".
 * The name is compared exactly (a LIKE pattern would treat "_" and "%" in it as wildcards), and the rest must hold no
 * further ": ", so the item for "HR" is never taken for the one for "HR: Payroll feed". The issue texts never contain ": ".
 */
export function openGeneratedItem(systemId: number, source: string, kind: string, name: string) {
  const prefix = `${kind} ${name}: `;
  return get<{ id: number }>(
    `SELECT id FROM poam_items WHERE system_id = ? AND source = ? AND status IN ('Open','Ongoing')
       AND substr(weakness, 1, length(?)) = ? AND instr(substr(weakness, length(?) + 1), ': ') = 0 ORDER BY id LIMIT 1`,
    systemId, source, prefix, prefix, prefix);
}
