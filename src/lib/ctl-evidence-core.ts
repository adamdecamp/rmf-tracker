// The evidence behind a control assessed Satisfied: a current artifact linked to the control, or the evidence the assessor
// recorded with the latest result (CA-2, CA-7). A Satisfied result with neither, or resting only on documents past their
// review date, is weaker than it looks. Inherited controls are the provider's. Pure.

export type EvidenceGap = "No evidence" | "Evidence review overdue";
/** One of the system's own controls assessed Satisfied: live linked artifacts, how many are past review, and whether the latest result records evidence. */
export type CtlEvidenceRow = { control_id: string; label: string; artifacts: number; overdue: number; note: boolean };

export function evidenceGap(r: CtlEvidenceRow): EvidenceGap | null {
  if (r.artifacts > r.overdue) return null;
  if (r.artifacts) return "Evidence review overdue";
  return r.note ? null : "No evidence";
}

export type EvidenceSummary = { satisfied: number; gaps: { control_id: string; label: string; gap: EvidenceGap }[] };
export function evidenceSummary(rows: CtlEvidenceRow[]): EvidenceSummary {
  return { satisfied: rows.length, gaps: rows.flatMap((r) => { const g = evidenceGap(r); return g ? [{ control_id: r.control_id, label: r.label, gap: g }] : []; }) };
}

const names = (xs: { label: string }[], n: number) => xs.slice(0, n).map((x) => x.label).join(", ") + (xs.length > n ? `, and ${xs.length - n} more` : "");

/** Sentences for next actions and readiness. */
export function evidenceLines(s: EvidenceSummary, n = 5): string[] {
  const none = s.gaps.filter((g) => g.gap === "No evidence"), old = s.gaps.filter((g) => g.gap === "Evidence review overdue");
  return [
    none.length ? `${none.length} control${none.length === 1 ? "" : "s"} assessed Satisfied ${none.length === 1 ? "has" : "have"} no linked artifact and no evidence recorded with the result (${names(none, n)})` : "",
    old.length ? `${old.length} control${old.length === 1 ? "" : "s"} assessed Satisfied ${old.length === 1 ? "rests" : "rest"} only on artifacts past their review date (${names(old, n)})` : "",
  ].filter(Boolean);
}
