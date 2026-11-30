// Assessments against a framework profile edition. Pure.
//
// Five things stay separate for every requirement: how far it is implemented, where its evidence stands, the
// assessment result, remediation, and (for the assessment as a whole) any formal assurance. A connected tool or a
// successful scan never sets a result; missing data is "Not assessed", and that counts against readiness, never for it.

export const RESULTS = ["Satisfied", "Partially satisfied", "Not satisfied", "Not applicable", "Not assessed"] as const;
export type PResult = (typeof RESULTS)[number];
export const IMPLEMENTATION = ["Not recorded", "Implemented", "Partially implemented", "Planned", "Not implemented"] as const;
export const EVIDENCE = ["Not collected", "Collected", "Reviewed", "Stale"] as const;
export const REMEDIATION = ["None", "Open", "In progress", "Done"] as const;

/** The kind of assessment. Only the formal ones carry a report or certificate reference, which is recorded, never computed. */
export const ASSESS_TYPES = ["Internal readiness", "Internal audit", "SOC 2 Type 1", "SOC 2 Type 2", "Certification audit", "Surveillance audit", "Other external assessment"] as const;
export type AssessType = (typeof ASSESS_TYPES)[number];
export const isFormal = (t: string) => !["Internal readiness", "Internal audit"].includes(t);

export const ASSESS_STATUSES = ["Planned", "In progress", "Completed"] as const;

/**
 * Dates an assessment needs. A SOC 2 Type 1 report is as of a date; a Type 2 report covers a period. Other types
 * may give either.
 */
export function periodProblem(x: { type: string; as_of: string | null; period_start: string | null; period_end: string | null }): string | null {
  if (!(ASSESS_TYPES as readonly string[]).includes(x.type)) return "Choose the assessment type.";
  if (x.period_start && x.period_end && x.period_end < x.period_start) return "The period ends before it starts.";
  if (x.type === "SOC 2 Type 1" && !x.as_of) return "A SOC 2 Type 1 report is as of a date: enter it.";
  if (x.type === "SOC 2 Type 1" && (x.period_start || x.period_end)) return "A SOC 2 Type 1 report is as of one date, not a period. Use Type 2 for a period.";
  if (x.type === "SOC 2 Type 2" && !(x.period_start && x.period_end)) return "A SOC 2 Type 2 report covers a period: enter its start and end.";
  return null;
}

/** What a result needs: not applicable needs its justification; a shortfall needs a note on what is missing. */
export function resultProblem(x: { result: string; justification: string; note: string }): string | null {
  if (!(RESULTS as readonly string[]).includes(x.result)) return "Choose a result.";
  if (x.result === "Not applicable" && !x.justification.trim()) return "Not applicable needs its justification (why the requirement is out of scope).";
  if ((x.result === "Not satisfied" || x.result === "Partially satisfied") && !x.note.trim()) return `${x.result} needs a note on what is missing.`;
  return null;
}

export type Row = { ref: string; result: PResult; evidence: string };

/**
 * The readiness picture of one assessment. The denominator is every assessable requirement minus those judged not
 * applicable; requirements not yet assessed stay in the denominator, so missing work never reads as passing.
 * Evidence still to be collected or gone stale is reported apart.
 */
export function assessmentScore(reqRefs: string[], rows: Row[]) {
  const by = new Map(rows.map((r) => [r.ref, r]));
  const n = { satisfied: 0, partial: 0, notSatisfied: 0, na: 0, notAssessed: 0, evidenceMissing: 0, evidenceStale: 0 };
  for (const ref of reqRefs) {
    const r = by.get(ref), res = r?.result ?? "Not assessed";
    if (res === "Satisfied") n.satisfied++; else if (res === "Partially satisfied") n.partial++; else if (res === "Not satisfied") n.notSatisfied++;
    else if (res === "Not applicable") n.na++; else n.notAssessed++;
    if (res === "Satisfied" || res === "Partially satisfied") { if (!r || r.evidence === "Not collected") n.evidenceMissing++; else if (r.evidence === "Stale") n.evidenceStale++; }
  }
  const inScope = reqRefs.length - n.na;
  const pct = inScope ? Math.round((1000 * n.satisfied) / inScope) / 10 : 0;
  const explain = inScope
    ? `${n.satisfied} of ${inScope} in-scope requirements satisfied (${pct}%); ${n.partial} partially, ${n.notSatisfied} not satisfied, ${n.notAssessed} not yet assessed (counted as not passing). ${n.na} judged not applicable and left out of the denominator.${n.evidenceMissing ? ` ${n.evidenceMissing} satisfied or partial result(s) have no evidence collected.` : ""}${n.evidenceStale ? ` ${n.evidenceStale} rest on stale evidence.` : ""} This is a readiness estimate from recorded results, not an audit opinion, attestation or certification.`
    : "Every requirement is judged not applicable, or the edition has none.";
  return { ...n, total: reqRefs.length, inScope, pct, explain };
}

/**
 * Starting a new assessment from an earlier one (a new period, or a new edition): earlier results come across only
 * as a reference ("previously …"), and every requirement starts Not assessed until someone confirms it. Requirements
 * of the new edition with no counterpart are listed, as are earlier ones that no longer exist.
 */
export function carryForward(prev: { ref: string; result: string }[], newRefs: string[]) {
  const old = new Map(prev.map((p) => [p.ref, p.result]));
  const set = new Set(newRefs);
  return {
    carried: newRefs.filter((r) => old.has(r)).map((ref) => ({ ref, previously: old.get(ref)! })),
    added: newRefs.filter((r) => !old.has(r)),
    dropped: prev.map((p) => p.ref).filter((r) => !set.has(r)),
  };
}

/** What the package says about itself: never more than the assessment is. */
export function packageStanding(a: { status: string; type: string; formal_ref: string; completed_at: string | null; completer: string | null }) {
  const formal = isFormal(a.type);
  return [
    a.status === "Completed" ? `Completed ${a.completed_at?.slice(0, 10) ?? ""}${a.completer ? ` by ${a.completer}` : ""}; the results are read-only.` : `Status ${a.status}: NOT FINAL. Results may still change.`,
    formal ? `Type ${a.type}${a.formal_ref ? `, report or certificate reference ${a.formal_ref}` : ", with no report or certificate reference recorded"}. The opinion, attestation or certification itself is the issuing body's document, not this package.`
      : `Type ${a.type}: an internal assessment. It is not an audit opinion, attestation, certification or authorization.`,
    "Tool findings and reused evidence are context offered to the assessor; the recorded result is the assessor's decision.",
  ];
}
