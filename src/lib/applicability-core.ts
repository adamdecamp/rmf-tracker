// Which framework profiles apply to which systems (or to the organization), as decided by people. Pure.
//
// Applicability is decided per profile family (ISO 27001, PCI DSS …), not per edition: the edition is chosen when an
// assessment starts. A decision carries its rationale and source (a contract, a regulation, a customer
// requirement), who made it and when, and an optional review date. Nothing here infers applicability.

import type { Reminder } from "./reminder-core.ts";

export const DECISIONS = ["Applies", "Does not apply", "Under review"] as const;
export type Decision = (typeof DECISIONS)[number];

export function applicabilityProblem(x: { decision: string; rationale: string; review_by: string | null; today: string }): string | null {
  if (!(DECISIONS as readonly string[]).includes(x.decision)) return "Choose whether the profile applies.";
  if (x.decision !== "Under review" && !x.rationale.trim()) return `"${x.decision}" needs its rationale: the contract, regulation or reason behind it.`;
  if (x.review_by && !/^\d{4}-\d{2}-\d{2}$/.test(x.review_by)) return "Review by: enter a date.";
  if (x.review_by && x.review_by < x.today) return "The review date is in the past.";
  return null;
}

export type ApplicabilityRow = { family: string; title: string; system_id: number | null; system: string | null; decision: Decision; review_by: string | null; assessments: number };

/** Where a decision stands: an applicable profile with no assessment yet is a gap; a passed review date is due. */
export function applicabilityState(r: Pick<ApplicabilityRow, "decision" | "review_by" | "assessments">, today: string): { label: string; tone: string } {
  if (r.review_by && r.review_by < today) return { label: "Review overdue", tone: "bad" };
  if (r.decision === "Under review") return { label: "Undecided", tone: "warn" };
  if (r.decision === "Applies" && !r.assessments) return { label: "No assessment yet", tone: "warn" };
  if (r.decision === "Applies") return { label: "Assessed", tone: "ok" };
  return { label: "Not applicable", tone: "" };
}

/** Reminders: decisions past their review date go to the system's ISSM and SO (administrators for the organization). */
export function applicabilityReminders(rows: ApplicabilityRow[], today: string): Reminder[] {
  return rows.filter((r) => r.review_by && r.review_by < today).map((r) => ({
    system_id: r.system_id ?? 0, system: r.system ?? "Organization", kind: "Review" as const, urgency: "Overdue" as const, due: r.review_by,
    roles: r.system_id ? ["ISSM", "SO"] : ["ADMIN"], path: `/frameworks/profiles/applicability`,
    title: `Applicability of ${r.title} (${r.decision.toLowerCase()}) was due for review ${r.review_by}.`,
  }));
}
