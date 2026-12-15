// Artifact lifecycle: review dates, default review cycles by category, and versions. Pure.

import { isOneOf } from "./guards-core.ts";

export const CATEGORIES = ["Evidence", "Policy", "Procedure", "System Security Plan", "Privacy Plan", "Contingency Plan", "Incident Response Plan", "Configuration Management Plan", "Assessment", "Scan Results", "STIG Checklist", "Network Diagram", "Data Flow Diagram", "Interconnection Agreement", "Authorization Letter", "POA&M Evidence", "Other"] as const;

/** Plans, procedures and diagrams are reviewed at least yearly (PL-2, CP-2, IR-8, CM-9, ...); other artifacts have no default. */
export const DEFAULT_REVIEW_MONTHS: Record<string, number> = {
  Policy: 12, Procedure: 12, "System Security Plan": 12, "Privacy Plan": 12, "Contingency Plan": 12, "Incident Response Plan": 12,
  "Configuration Management Plan": 12, "Network Diagram": 12, "Data Flow Diagram": 12,
};
export const DUE_SOON_DAYS = 30;

export function addMonths(date: string, months: number) {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  t.setUTCDate(Math.min(d, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
  return t.toISOString().slice(0, 10);
}

/** The review date to store: the one given, or the category's default cycle from today, or none. */
export function reviewDateFor(given: string | null, category: string, today: string) {
  if (given) return given;
  const m = DEFAULT_REVIEW_MONTHS[category];
  return m ? addMonths(today, m) : null;
}

export type State = "Current" | "Review due soon" | "Review overdue" | "No review date" | "Superseded";
/**
 * The documents a picker offers: the current ones, plus any already linked that aren't among them (an older version,
 * or one past the list's limit), so saving the form keeps the link. Older versions are labelled.
 */
export function pickerChoices<T extends { id: number; title: string; superseded_at?: string | null; category?: string }>(current: T[], linked: T[]): { id: number; title: string; category?: string }[] {
  const have = new Set(current.map((a) => a.id));
  const extra = linked.filter((a, i) => !have.has(a.id) && linked.findIndex((b) => b.id === a.id) === i);
  return [...current, ...extra].map((a) => ({ id: a.id, title: a.superseded_at ? `${a.title} (older version)` : a.title, ...(a.category !== undefined ? { category: a.category } : {}) }));
}

export function stateOf(a: { expires_at: string | null; superseded_at?: string | null }, today: string): State {
  if (a.superseded_at) return "Superseded";
  if (!a.expires_at) return "No review date";
  if (a.expires_at < today) return "Review overdue";
  return Math.round((Date.parse(a.expires_at) - Date.parse(today)) / 86400000) <= DUE_SOON_DAYS ? "Review due soon" : "Current";
}

export function summary(list: { expires_at: string | null; superseded_at?: string | null }[], today: string) {
  const live = list.filter((a) => !a.superseded_at);
  const s = (x: State) => live.filter((a) => stateOf(a, today) === x).length;
  return { total: live.length, overdue: s("Review overdue"), soon: s("Review due soon"), current: s("Current"), undated: s("No review date"), versions: list.length - live.length };
}

/** A recorded review sets the next date this many months on; the category default, or 12 months. */
export const nextAfterReview = (category: string, reviewedOn: string, months?: number) => addMonths(reviewedOn, months ?? DEFAULT_REVIEW_MONTHS[category] ?? 12);

export function editProblem(x: { title: string; category: string; expires_at: string | null }, today: string) {
  if (!x.title.trim()) return "Give the artifact a title.";
  if (!isOneOf(CATEGORIES, x.category)) return "Choose a category.";
  if (x.expires_at && x.expires_at < today) return "The review date is in the past; record a review instead.";
  return null;
}
