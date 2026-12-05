// Which control baseline matches a system's categorization. Pure.

/**
 * The baseline to suggest: CNSSI 1253 for a national security system (Rev. 5, where RAMP bundles it; per objective when C,
 * I and A are all set, otherwise at the highest of them), otherwise SP 800-53B (Rev. 5) or the Rev. 4 baseline at the FIPS 200
 * high-water mark. Null until the system is categorized.
 */
export function suggestBaseline(impact: string | null, rev: string, nss: boolean, cia?: { c: string | null; i: string | null; a: string | null }): string | null {
  if (!impact) return null;
  const lvl = impact.toLowerCase();
  // CNSSI 1253 keeps C, I and A separate: with all three set, the per-objective baseline fits the categorization.
  if (nss && rev === "rev5") return cia?.c && cia.i && cia.a ? "cnssi-cia" : `cnssi-${lvl}`;
  return `${rev === "rev4" ? "rev4" : "nist"}-${lvl}`;
}

/**
 * How a system's controls compare with what its baseline selects now (after recategorization, a baseline change or a
 * catalog update). Missing: selected by the baseline, in the catalog, and not on the system at all (a control tailored out
 * is a recorded decision, not missing). Extra: added by a baseline, still included, and no longer selected; these are only
 * for review, since tailoring out needs a justification and is never done automatically.
 */
export function baselineDrift(required: string[], have: { control_id: string; origin: string; included: number }[], known: Set<string>) {
  const req = new Set(required.filter((id) => known.has(id)));
  const on = new Set(have.map((r) => r.control_id));
  return {
    missing: [...req].filter((id) => !on.has(id)),
    extra: have.filter((r) => r.origin === "baseline" && r.included && !req.has(r.control_id)).map((r) => r.control_id),
  };
}

/** Two baselines' controls compared, each list in the catalog order it came in: what only A selects, only B, and how many both. */
export function compareBaselines<T extends { id: string }>(a: T[], b: T[]): { onlyA: T[]; onlyB: T[]; both: number } {
  const inA = new Set(a.map((c) => c.id)), inB = new Set(b.map((c) => c.id));
  return { onlyA: a.filter((c) => !inB.has(c.id)), onlyB: b.filter((c) => !inA.has(c.id)), both: a.filter((c) => inB.has(c.id)).length };
}
