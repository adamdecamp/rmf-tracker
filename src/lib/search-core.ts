// Global search: turn what someone typed into safe LIKE clauses, and pick a snippet around the match. Pure.

export const MIN_LEN = 2, MAX_LEN = 100, MAX_TERMS = 6;

/** Split a query into terms. "Quoted phrases" stay together. Returns null when there is nothing worth searching. */
export function parseQuery(q: string): string[] | null {
  const t = q.trim().slice(0, MAX_LEN);
  const terms: string[] = [];
  for (const m of t.matchAll(/"([^"]+)"|(\S+)/g)) { const s = (m[1] ?? m[2] ?? "").trim(); if (s && !terms.some((x) => x.toLowerCase() === s.toLowerCase())) terms.push(s); }
  const kept = terms.filter((x) => x.length >= MIN_LEN).slice(0, MAX_TERMS);
  return kept.length ? kept : null;
}

/** A LIKE pattern matching the term anywhere, with %, _ and the escape character escaped. */
export const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Every term must appear somewhere in the given columns (case-insensitive for ASCII, as SQLite's LIKE is). */
export function matchClause(columns: string[], terms: string[]) {
  const hay = columns.map((c) => `COALESCE(${c}, '')`).join(" || ' ' || ");
  return { sql: terms.map(() => `(${hay}) LIKE ? ESCAPE '\\'`).join(" AND "), args: terms.map(likePattern) };
}

/** About `width` characters around the first term found, with ellipses where text was cut. */
export function snippet(text: string, terms: string[], width = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= width) return flat;
  const lower = flat.toLowerCase();
  const at = terms.map((t) => lower.indexOf(t.toLowerCase())).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, Math.min(at - Math.floor(width / 3), flat.length - width));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + width).trim()}${start + width < flat.length ? "…" : ""}`;
}

/** Split text into plain and highlighted parts for display. */
export function highlight(text: string, terms: string[]): { t: string; hit: boolean }[] {
  if (!terms.length) return [{ t: text, hit: false }];
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(re).filter((p) => p !== "").map((p) => ({ t: p, hit: terms.some((t) => t.toLowerCase() === p.toLowerCase()) }));
}
