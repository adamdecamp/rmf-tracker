// Organization-wide pages (the portfolio, metrics and ConMon) build a row for every system from the same per-system
// lookups each system's own pages use: at 500 systems that is tens of thousands of small queries, each cheap, together
// most of the page's time. Inside orgBatch(fn), a lookup written with perSystem() reads every system's rows in one
// query the first time it is asked and answers each system from memory after that. Outside it, the lookup runs its own
// per-system query as before, so a system's pages and anything that writes see no difference.
//
// The scope lasts only while fn runs, and fn must be synchronous (node:sqlite is): no other request runs in between,
// and nothing fn does should write the tables a batched lookup reads.
import { all } from "./db";

let scope: Map<string, unknown> | null = null;

/** Run fn with per-system lookups read once for all systems. Nested calls share the outer scope. */
export function orgBatch<T>(fn: () => T): T {
  if (scope) return fn();
  scope = new Map();
  try {
    const r = fn();
    if (r instanceof Promise) throw new Error("orgBatch takes a synchronous function");
    return r;
  } finally { scope = null; }
}

/**
 * One system's answer: from every system's answers, read once with `every` (keyed by system id) inside orgBatch, or
 * from `one` outside it. A system missing from `every` gets `none`. An array or row answer is copied (shallow), so a
 * caller that sorts an array or sets a field in place doesn't change it for the next.
 */
export function perSystem<R>(key: string, systemId: number, one: () => R, every: () => Map<number, R>, none: R): R {
  if (!scope) return one();
  const m = onceInBatch(key, every);
  const r = m.has(systemId) ? m.get(systemId)! : none;
  return (Array.isArray(r) ? [...r] : r && typeof r === "object" && !(r instanceof Map) ? copy(r) : r) as R;
}

/** An organization-wide read (not per system) made once inside orgBatch, and each time outside it. Callers must not change what it returns. */
export function onceInBatch<R>(key: string, load: () => R): R {
  if (!scope) return load();
  if (!scope.has(key)) scope.set(key, load());
  return scope.get(key) as R;
}

/** Rows of every system, grouped by their system_id in the order read; `strip` drops system_id from each row (for a lookup whose per-system query doesn't return it). */
export function bySystemId<T extends { system_id: number }>(rows: T[], strip: true): Map<number, Omit<T, "system_id">[]>;
export function bySystemId<T extends { system_id: number }>(rows: T[], strip?: false): Map<number, T[]>;
export function bySystemId<T extends { system_id: number }>(rows: T[], strip = false) {
  const m = new Map<number, unknown[]>();
  for (const r of rows) {
    let xs = m.get(r.system_id);
    if (!xs) m.set(r.system_id, (xs = []));
    if (strip) { const x = copy(r) as Partial<T>; delete x.system_id; xs.push(x); } else xs.push(r);
  }
  return m;
}

/** A shallow copy with the same prototype (node:sqlite's rows have none), so a batched row equals the per-system one. */
const copy = <T extends object>(r: T): T => Object.assign(Object.create(Object.getPrototypeOf(r)), r);

/**
 * One system's rows from a query that selects the table's system_id (`x.*` does): `sql(where, by)` is the query with
 * `where` in its WHERE clause ("x.system_id = ?" for one system, "1" for all) and `by` leading its ORDER BY ("" or
 * "x.system_id, "), so each system's rows come in the same order either way. `col` is "x.system_id". A query whose
 * per-system rows don't carry system_id selects it only when `by` is set, and passes `strip`.
 */
export function systemRows<T>(key: string, systemId: number, col: string, sql: (where: string, by: string) => string, strip = false): T[] {
  return perSystem(key, systemId, () => all<T>(sql(`${col} = ?`, ""), systemId),
    () => bySystemId(all<T & { system_id: number }>(sql("1", `${col}, `)), strip as false) as Map<number, T[]>, []);
}
