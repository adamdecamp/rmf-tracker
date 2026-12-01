// Which control baseline matches a system's categorization. Pure.

/**
 * The baseline to suggest: CNSSI 1253 for a national security system (Rev. 5, where RAMP bundles it; at the highest of
 * C, I and A, as the Select step applies it), otherwise SP 800-53B (Rev. 5) or the Rev. 4 baseline at the FIPS 200
 * high-water mark. Null until the system is categorized.
 */
export function suggestBaseline(impact: string | null, rev: string, nss: boolean): string | null {
  if (!impact) return null;
  const lvl = impact.toLowerCase();
  if (nss && rev === "rev5") return `cnssi-${lvl}`;
  return `${rev === "rev4" ? "rev4" : "nist"}-${lvl}`;
}
