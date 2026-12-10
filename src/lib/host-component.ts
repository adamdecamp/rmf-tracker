import { all } from "./db";

/**
 * Find the component a scanned host belongs to. A name match wins over an
 * address match. When more than one component fits at the deciding step, the
 * host is "ambiguous": the caller must neither link it nor create another
 * component, because either would pin results on a guess.
 */
export function findHostComponent(systemId: number, names: string[], addrs: string[]): { id: number } | "none" | "ambiguous" {
  const pick = (rows: { id: number }[]) => (rows.length === 1 ? { id: rows[0].id } : rows.length > 1 ? ("ambiguous" as const) : null);
  const ns = [...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean))];
  if (ns.length) {
    const hit = pick(all<{ id: number }>(`SELECT id FROM components WHERE system_id = ? AND lower(name) IN (${ns.map(() => "?").join(",")}) LIMIT 2`, systemId, ...ns));
    if (hit) return hit;
  }
  const as = [...new Set(addrs.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  if (as.length) {
    const hit = pick(all<{ id: number }>(`SELECT id FROM components WHERE system_id = ? AND ip_or_fqdn <> '' AND lower(ip_or_fqdn) IN (${as.map(() => "?").join(",")}) LIMIT 2`, systemId, ...as));
    if (hit) return hit;
  }
  return "none";
}
