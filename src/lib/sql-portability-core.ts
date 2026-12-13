// SQL that only SQLite understands, sorted by how it would reach PostgreSQL (see the PostgreSQL plan, phase 1). RAMP
// runs on SQLite; nothing here changes that. The list keeps new code from adding to the work, and says which SQLite
// spellings are fine to keep.
//
//  - "rewrite": syntax PostgreSQL has no way to accept, so each use must change before it can run there. A test counts
//    them and fails when the count goes up (tests/sql-portability.test.ts); lower its baseline when you remove some.
//  - "shim": SQLite functions PostgreSQL can be given under the same name and meaning (a small compatibility schema of
//    SQL functions and aggregates), so code may keep using them.

export type Rule = { id: string; pattern: RegExp; route: "rewrite" | "shim"; use: string };

export const RULES: Rule[] = [
  { id: "insert-or", pattern: /\bINSERT\s+OR\s+(IGNORE|REPLACE|ABORT|FAIL|ROLLBACK)\b/gi, route: "rewrite", use: "INSERT ... ON CONFLICT DO NOTHING, or ON CONFLICT(key) DO UPDATE SET ... = excluded...." },
  { id: "collate-nocase", pattern: /\bCOLLATE\s+NOCASE\b/gi, route: "rewrite", use: "compare lower(x) = lower(?), with an index on lower(x) where it needs one" },
  { id: "rowid", pattern: /\browid\b/g, route: "rewrite", use: "the table's own id column" },
  { id: "last-insert-rowid", pattern: /\blastInsertRowid\b/g, route: "rewrite", use: "INSERT ... RETURNING id" },
  { id: "pragma", pattern: /\bPRAGMA\b/g, route: "rewrite", use: "keep PRAGMA inside db.ts only" },
  { id: "json-each", pattern: /\bjson_each\s*\(/g, route: "rewrite", use: "pass the values as separate parameters, or a helper that expands them" },
  { id: "sqlite-master", pattern: /\bsqlite_master\b/g, route: "rewrite", use: "keep schema inspection inside db.ts only" },
  { id: "datetime", pattern: /\bdatetime\s*\(/g, route: "shim", use: "datetime('now') and datetime(x, modifier) as text 'YYYY-MM-DD HH:MM:SS'" },
  { id: "date", pattern: /\bdate\s*\('now'/g, route: "shim", use: "date('now'[, modifier]) as text 'YYYY-MM-DD'" },
  { id: "julianday", pattern: /\bjulianday\s*\(/g, route: "shim", use: "day numbers for date differences" },
  { id: "group-concat", pattern: /\bgroup_concat\s*\(/g, route: "shim", use: "group_concat(DISTINCT x); with a separator, prefer string_agg(x, sep), which both accept" },
  { id: "instr", pattern: /\binstr\s*\(/g, route: "shim", use: "position of a substring" },
  { id: "printf", pattern: /\bprintf\s*\(/g, route: "shim", use: "formatting numbers in SQL" },
  { id: "json-group-array", pattern: /\bjson_group_array\s*\(/g, route: "shim", use: "an aggregate to a JSON array" },
  { id: "json-extract", pattern: /\bjson_extract\s*\(/g, route: "shim", use: "one value out of a JSON text" },
];

/** How many times each rule matches in a text. */
export function countRules(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of RULES) out[r.id] = (text.match(r.pattern) ?? []).length;
  return out;
}
