// CNSSI 1253 baselines for national security systems, from its Appendix D (bundled in data/cnssi). Pure.
// CNSSI 1253 keeps confidentiality, integrity and availability separate: each control is marked, per objective, at the
// levels whose baseline includes it (X: in the SP 800-53B baseline for NSS; +: added for NSS).

export type Level = "Low" | "Moderate" | "High";
export type CnssiRow = { c: string; i: string; a: string };
export type CnssiData = { source: { title: string; released: string; sha256: string; inferred: Record<string, string> }; controls: Record<string, CnssiRow> };

const col = (l: Level) => ({ Low: 0, Moderate: 1, High: 2 })[l];
const marked = (s: string, l: Level) => s[col(l)] === "X" || s[col(l)] === "+";

/** Controls a system needs at its confidentiality, integrity and availability levels: the union of the three. */
export function cnssiSelect(d: CnssiData, cia: { c: Level; i: Level; a: Level }): string[] {
  return Object.entries(d.controls).filter(([, r]) => marked(r.c, cia.c) || marked(r.i, cia.i) || marked(r.a, cia.a)).map(([id]) => id);
}

/** The single-level baseline (all three objectives at one level), as the CNSSI 1253 Low, Moderate and High choices. */
export const cnssiUniform = (d: CnssiData, l: Level) => cnssiSelect(d, { c: l, i: l, a: l });

/** Controls added for NSS ("+") at these levels: what CNSSI 1253 adds beyond the NIST baselines. */
export function cnssiAdded(d: CnssiData, cia: { c: Level; i: Level; a: Level }): string[] {
  const plus = (s: string, l: Level) => s[col(l)] === "+";
  return Object.entries(d.controls).filter(([, r]) => plus(r.c, cia.c) || plus(r.i, cia.i) || plus(r.a, cia.a)).map(([id]) => id);
}

export type CnssiWhy = { obj: "Confidentiality" | "Integrity" | "Availability"; level: Level; mark: "X" | "+" };
const OBJS = [["c", "Confidentiality"], ["i", "Integrity"], ["a", "Availability"]] as const;

/**
 * Why CNSSI 1253 selects a control for a system: the objectives whose level marks it (X or +), with the mark. Empty when
 * the control isn't in Appendix D or no objective's level selects it; null levels (an uncategorized objective) count as no.
 */
export function cnssiWhy(row: CnssiRow | undefined, cia: { c: Level | null; i: Level | null; a: Level | null }): CnssiWhy[] {
  if (!row) return [];
  const out: CnssiWhy[] = [];
  for (const [k, obj] of OBJS) {
    const l = cia[k];
    if (!l) continue;
    const m = row[k][col(l)];
    if (m === "X" || m === "+") out.push({ obj, level: l, mark: m });
  }
  return out;
}
