// Crosswalks between two loaded profile editions, supplied by the customer (a mapping they wrote, or one they are
// licensed to use). Pure. Each pair says a requirement of one profile relates to a requirement of the other; RAMP
// uses the pairs to carry accepted mappings across and to show related results, never to set a mapping or result.

import type { Suggestion } from "./map-suggest-core.ts";

/** "Related" is the default; the others follow the OLIR relationship names when the file gives them. */
export const XW_RELATIONS = ["Related", "Equal", "Subset of", "Superset of", "Intersects with"] as const;
export type XwRelation = (typeof XW_RELATIONS)[number];

export type XwPair = { from_ref: string; to_ref: string; relation: XwRelation };

/**
 * Pairs from a sheet: the first two columns are the two profiles' identifiers (or columns named after them), an
 * optional Relationship column. Identifiers must exist in each profile; problems are listed by row.
 */
export function parseCrosswalk(rows: string[][], fromRefs: Set<string>, toRefs: Set<string>, names: { from: string; to: string }) {
  const norm = (s: string) => s.trim().toLowerCase();
  const isHead = (r: string[]) => r.some((c) => /^relationship$/i.test((c ?? "").trim())) || (r[0] && !fromRefs.has(r[0].trim()) && r[1] && !toRefs.has(r[1].trim()) && r.slice(0, 2).every((c) => /[a-z]{3,}/i.test(c ?? "")));
  const h = rows.findIndex((r) => r.some((c) => (c ?? "").trim()));
  if (h < 0) throw new Error("The file is empty.");
  const first = rows[h] ?? [], head = isHead(first) ? first.map((c) => norm(c ?? "")) : null;
  const col = (want: string, dflt: number) => { if (!head) return dflt; const i = head.findIndex((c) => c === norm(want)); return i >= 0 ? i : dflt; };
  const fi = col(names.from, 0), ti = col(names.to, 1), ri = head ? head.findIndex((c) => c === "relationship") : -1;
  const pairs: XwPair[] = [], errors: string[] = [], seen = new Set<string>();
  for (const [i, r] of rows.slice(head ? h + 1 : h).entries()) {
    const line = `Row ${(head ? h + 2 : h + 1) + i}`;
    const a = (r[fi] ?? "").trim(), b = (r[ti] ?? "").trim();
    if (!a && !b) continue;
    if (!a || !b) { errors.push(`${line}: both identifiers are needed.`); continue; }
    if (!fromRefs.has(a)) { errors.push(`${line}: "${a.slice(0, 40)}" is not a requirement of ${names.from}.`); continue; }
    if (!toRefs.has(b)) { errors.push(`${line}: "${b.slice(0, 40)}" is not a requirement of ${names.to}.`); continue; }
    const relRaw = ri >= 0 ? (r[ri] ?? "").trim() : "";
    const relation = (relRaw ? XW_RELATIONS.find((x) => norm(x) === norm(relRaw)) : "Related") as XwRelation | undefined;
    if (!relation) { errors.push(`${line}: relationship "${relRaw.slice(0, 30)}" is not one of ${XW_RELATIONS.join(", ")}.`); continue; }
    const k = `${a}|${b}`; if (seen.has(k)) continue; seen.add(k);
    pairs.push({ from_ref: a, to_ref: b, relation });
  }
  return { pairs, errors };
}

/**
 * Suggestions through crosswalk pairs: for each requirement of the target profile, the controls whose mapping to a
 * paired requirement of the other profile was accepted. Equal pairs give Medium confidence; others Low.
 */
export function pairSuggestions(targetReqs: { ref: string; kind: string }[], pairs: { mine: string; theirs: string; relation: XwRelation }[], otherAccepted: Map<string, number[]>, skip: Set<string>, label: string, otherName: string): Suggestion[] {
  const live = new Set(targetReqs.filter((r) => r.kind !== "Domain").map((r) => r.ref));
  const found = new Map<string, { control_id: number; req_ref: string; via: string[]; equal: boolean }>();
  for (const p of pairs) {
    if (!live.has(p.mine)) continue;
    for (const c of otherAccepted.get(p.theirs) ?? []) {
      const k = `${c}|${p.mine}`; if (skip.has(k)) continue;
      const f = found.get(k) ?? { control_id: c, req_ref: p.mine, via: [], equal: false };
      const v = `${otherName} ${p.theirs}${p.relation !== "Related" ? ` (${p.relation.toLowerCase()})` : ""}`;
      if (!f.via.includes(v)) f.via.push(v);
      f.equal = f.equal || p.relation === "Equal"; found.set(k, f);
    }
  }
  return [...found.values()].map((f) => ({
    control_id: f.control_id, req_ref: f.req_ref, source: "Reference mapping" as const, score: f.equal ? 0.6 : 0.35, confidence: f.equal ? "Medium" as const : "Low" as const, relation: "Supporting" as const,
    basis: `Through the crosswalk "${label}": this control's accepted mapping to ${f.via.slice(0, 3).join("; ")}${f.via.length > 3 ? ` and ${f.via.length - 3} more` : ""}.`,
    limitations: "Carried across two mappings (the accepted one, and the crosswalk); the reviewer confirms how much of this requirement the control covers.",
    terms: [], refs: [],
  }));
}
