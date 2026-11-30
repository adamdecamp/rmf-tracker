// Evidence attached to library controls, and the cross-framework matrix. Pure.
//
// Evidence belongs to an internal control and is reused through the control's accepted mappings. Reuse is a
// suggestion for the assessor: each requirement's own scope, timing and assessment criteria still decide whether the
// evidence fits, so nothing here sets an assessment result.

export const EVIDENCE_KINDS = [
  "Policy", "Procedure", "Training record", "Access review", "Recovery exercise", "Supplier assessment", "Management approval",
  "Tool output", "Configuration result", "Vulnerability scan", "Other",
] as const;
export const EVIDENCE_REVIEW = ["Awaiting review", "Accepted", "Rejected"] as const;

export type EvidenceLite = { collected_on: string | null; valid_until: string | null; review: string };

/** Where a piece of evidence stands on a given day: stale once past its valid-until date, and not usable until accepted. */
export function evidenceState(e: EvidenceLite, today: string): "Current" | "Stale" | "Awaiting review" | "Rejected" | "No date" {
  if (e.review === "Rejected") return "Rejected";
  if (e.valid_until && e.valid_until < today) return "Stale";
  if (e.review !== "Accepted") return "Awaiting review";
  if (!e.collected_on) return "No date";
  return "Current";
}

/** Whether evidence falls inside an assessment's window: collected no later than its end, and still valid at its start. */
export function fitsPeriod(e: EvidenceLite, p: { as_of: string | null; period_start: string | null; period_end: string | null }): { fits: boolean; why: string } {
  const end = p.period_end ?? p.as_of, start = p.period_start ?? p.as_of;
  if (!e.collected_on) return { fits: false, why: "no collection date" };
  if (end && e.collected_on > end) return { fits: false, why: `collected ${e.collected_on}, after the assessment date` };
  if (start && e.valid_until && e.valid_until < start) return { fits: false, why: `valid only until ${e.valid_until}, before the period` };
  return { fits: true, why: "" };
}

export function evidenceProblem(x: { kind: string; title: string; collected_on: string | null; valid_until: string | null; today: string }): string | null {
  if (!(EVIDENCE_KINDS as readonly string[]).includes(x.kind)) return "Choose the kind of evidence.";
  if (!x.title.trim()) return "Give the evidence a title.";
  if (x.collected_on && x.collected_on > x.today) return "The collection date is in the future.";
  if (x.collected_on && x.valid_until && x.valid_until < x.collected_on) return "Valid-until is before the collection date.";
  return null;
}

/** Evidence review: by someone other than the person who added it (two-person review), as for mappings. */
export function evidenceReviewProblem(x: { review: string; addedBy: number | null; reviewer: number; note: string }): string | null {
  if (!(EVIDENCE_REVIEW as readonly string[]).includes(x.review)) return "Choose a review decision.";
  if (x.review === "Accepted" && x.addedBy === x.reviewer) return "Someone other than the person who added this evidence reviews it.";
  if (x.review === "Rejected" && !x.note.trim()) return "Say why the evidence is rejected.";
  return null;
}

export type MatrixMap = { control_id: number; profile_id: number; relation: string; review: string };

/**
 * The cross-framework matrix: for each control and profile edition, how many requirements it is mapped to, split
 * into accepted (by strongest relationship) and awaiting review. Rejected mappings are left out.
 */
export function matrix(maps: MatrixMap[]) {
  const cell = new Map<string, { full: number; partial: number; supporting: number; awaiting: number }>();
  for (const m of maps) {
    if (m.review === "Rejected") continue;
    const k = `${m.control_id}:${m.profile_id}`, c = cell.get(k) ?? { full: 0, partial: 0, supporting: 0, awaiting: 0 };
    if (m.review !== "Accepted") c.awaiting++; else if (m.relation === "Full") c.full++; else if (m.relation === "Partial") c.partial++; else c.supporting++;
    cell.set(k, c);
  }
  return (controlId: number, profileId: number) => cell.get(`${controlId}:${profileId}`) ?? null;
}
