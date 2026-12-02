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

/** Days before valid-until that evidence is flagged as expiring. */
export const EXPIRY_LEAD_DAYS = 30;

/**
 * Reminders for accepted library evidence that has expired or expires within 30 days, unless the same control has
 * newer accepted evidence of the same kind valid for longer (it was replaced). They go to the control's owner, or
 * else to the system's ISSM and ISSO (administrators for organization-wide evidence).
 */
export function libEvidenceReminders(rows: { id: number; control_id: number; control_ref: string; owner_id: number | null; kind: string; title: string; system_id: number | null; system: string | null; valid_until: string | null; review: string }[], today: string): import("./reminder-core.ts").Reminder[] {
  const lead = new Date(Date.parse(`${today}T00:00:00Z`) + EXPIRY_LEAD_DAYS * 86400000).toISOString().slice(0, 10);
  const accepted = rows.filter((r) => r.review === "Accepted" && r.valid_until);
  return accepted.filter((r) => r.valid_until! <= lead && !accepted.some((o) => o.id !== r.id && o.control_id === r.control_id && o.kind === r.kind && (o.system_id ?? 0) === (r.system_id ?? 0) && o.valid_until! > r.valid_until! && o.valid_until! > lead))
    .map((r) => ({
      system_id: r.system_id ?? 0, system: r.system ?? "Organization", kind: "Evidence" as const, urgency: r.valid_until! < today ? "Overdue" as const : "Due soon" as const, due: r.valid_until,
      roles: r.system_id ? ["ISSM", "ISSO"] : ["ADMIN"], ...(r.owner_id ? { users: [r.owner_id] } : {}), path: `/control-library/${r.control_id}`,
      title: `${r.control_ref}: ${r.kind} "${r.title.slice(0, 100)}" ${r.valid_until! < today ? "expired" : "expires"} ${r.valid_until}.`,
    }));
}

/** The coverage matrix as CSV rows: one row per control, one column per edition, and the editions' coverage last. */
export function matrixCsvRows(controls: { id: number; ref: string; title: string }[], profiles: { id: number; title: string; edition: string }[],
  cell: (c: number, p: number) => { full: number; partial: number; supporting: number; awaiting: number } | null, coverage: (p: number) => { full: number; partial: number; total: number }) {
  const text = (x: ReturnType<typeof cell>) => !x ? "" : [[x.full && `${x.full} full`, x.partial && `${x.partial} partial`, x.supporting && `${x.supporting} supporting`].filter(Boolean).join(", ") || "none accepted", x.awaiting ? `${x.awaiting} awaiting review (not coverage)` : ""].filter(Boolean).join("; ");
  return [
    ["Control ID", "Control Title", ...profiles.map((p) => `${p.title} ${p.edition}`)],
    ...controls.map((c) => [c.ref, c.title, ...profiles.map((p) => text(cell(c.id, p.id)))]),
    ["Edition coverage", "", ...profiles.map((p) => { const v = coverage(p.id); return `${v.full} full and ${v.partial} partial of ${v.total} requirements`; })],
  ];
}
