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
