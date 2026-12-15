// Which framework profiles apply to which systems (or to the organization), as decided by people. Pure.
//
// Applicability is decided per profile family (ISO 27001, PCI DSS …), not per edition: the edition is chosen when an
// assessment starts. A decision carries its rationale and source (a contract, a regulation, a customer
// requirement), who made it and when, and an optional review date. Nothing here infers applicability.

import { isOneOf } from "./guards-core.ts";
import type { Reminder } from "./reminder-core.ts";
import { addMonthsIso, isDate } from "./accred-core.ts";

export const DECISIONS = ["Applies", "Does not apply", "Under review"] as const;
export type Decision = (typeof DECISIONS)[number];

export function applicabilityProblem(x: { decision: string; rationale: string; review_by: string | null; today: string }): string | null {
  if (!isOneOf(DECISIONS, x.decision)) return "Choose whether the profile applies.";
  if (x.decision !== "Under review" && !x.rationale.trim()) return `"${x.decision}" needs its rationale: the contract, regulation or reason behind it.`;
  if (x.review_by && !isDate(x.review_by)) return "Review by: enter a date.";
  if (x.review_by && x.review_by < x.today) return "The review date is in the past.";
  return null;
}

export type ApplicabilityRow = { family: string; title: string; system_id: number | null; system: string | null; unit_id: number | null; unit: string | null; decision: Decision; review_by: string | null; assessments: number };

/** Where a decision stands: an applicable profile with no assessment yet is a gap; a passed review date is due. */
export function applicabilityState(r: Pick<ApplicabilityRow, "decision" | "review_by" | "assessments">, today: string): { label: string; tone: string } {
  if (r.review_by && r.review_by < today) return { label: "Review overdue", tone: "bad" };
  if (r.decision === "Under review") return { label: "Undecided", tone: "warn" };
  if (r.decision === "Applies" && !r.assessments) return { label: "No assessment yet", tone: "warn" };
  if (r.decision === "Applies") return { label: "Assessed", tone: "ok" };
  return { label: "Not applicable", tone: "" };
}

/** Reminders: decisions past their review date go to the system's ISSM and SO (administrators for the organization). */
export function applicabilityReminders(rows: ApplicabilityRow[], today: string, unitDeciders?: Map<number, number[]>): Reminder[] {
  return rows.filter((r) => r.review_by && r.review_by < today).map((r) => ({
    system_id: r.system_id ?? 0, system: r.system ?? r.unit ?? "Organization", kind: "Review" as const, urgency: "Overdue" as const, due: r.review_by,
    roles: r.system_id ? ["ISSM", "SO"] : ["ADMIN"], path: `/frameworks/profiles/applicability`,
    // A business unit's decision goes to whoever may decide it (named people; the roster reaches them at the organization level).
    ...(!r.system_id && r.unit_id && unitDeciders?.get(r.unit_id)?.length ? { users: unitDeciders.get(r.unit_id) } : {}),
    title: `Applicability of ${r.title} (${r.decision.toLowerCase()}) was due for review ${r.review_by}.`,
  }));
}

export type ScopedDecision = { system_id: number | null; unit_id: number | null; decision: Decision; rationale: string; reassess_months?: number | null };

/**
 * The decision that holds for a system: its own; otherwise the nearest business unit's above it (`unitChain` runs from
 * the system's unit up to the top); otherwise the organization's. Null when nothing has been decided.
 */
export function effectiveDecision(systemId: number | null, unitChain: { id: number; name: string }[], ds: ScopedDecision[]):
  { decision: Decision; rationale: string; from: string; reassess_months: number | null } | null {
  const pick = (d: ScopedDecision, from: string) => ({ decision: d.decision, rationale: d.rationale, from, reassess_months: d.reassess_months ?? null });
  if (systemId) { const own = ds.find((d) => d.system_id === systemId); if (own) return pick(own, "this system"); }
  for (const u of unitChain) { const d = ds.find((x) => !x.system_id && x.unit_id === u.id); if (d) return pick(d, u.name); }
  const org = ds.find((d) => !d.system_id && !d.unit_id);
  return org ? pick(org, "the organization") : null;
}

/** A unit's chain upward, from the unit itself to the top. Stops on a loop. */
export function unitChain(unitId: number | null, units: { id: number; parent_id: number | null; name: string }[]) {
  const by = new Map(units.map((u) => [u.id, u])), out: { id: number; name: string }[] = [], seen = new Set<number>();
  for (let id = unitId; id && !seen.has(id); id = by.get(id)?.parent_id ?? null) { seen.add(id); const u = by.get(id); if (!u) break; out.push({ id: u.id, name: u.name }); }
  return out;
}

/**
 * Whether a profile that applies is due for reassessment: none completed yet, or the latest completed more than
 * `months` ago. "Due soon" within 30 days of that. Null when no cadence is set or it doesn't apply.
 */
export function reassessState(x: { decision: Decision | null; months: number | null; lastCompleted: string | null }, today: string): { state: "Never assessed" | "Overdue" | "Due soon"; due: string | null } | null {
  if (x.decision !== "Applies" || !x.months) return null;
  if (!x.lastCompleted) return { state: "Never assessed", due: null };
  // The same day `months` later, or that month's last day (Aug 31 + 6 months is Feb 28, not Mar 3).
  const due = addMonthsIso(x.lastCompleted, x.months), soon = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10);
  return due < today ? { state: "Overdue", due } : due <= soon ? { state: "Due soon", due } : null;
}
