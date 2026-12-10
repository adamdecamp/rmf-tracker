import "server-only";
import { all, get } from "./db";
import { systemRows } from "./org-batch";
import { reviewState, controlCadence, type ReviewRow } from "./reviews-core";
import { controlAcronym } from "./emass-core";
import { visibleSystemIds, type User } from "./auth";
export * from "./reviews-core";
export { controlAcronym as controlAcronymForSsp } from "./emass-core";

export type ReviewEvent = { id: number; review_id: number; done_on: string; outcome: string; summary: string; artifact_id: number | null; artifact_title: string | null; poam_id: number | null; recorded_by_name: string | null; recorded_at: string };
export type ReviewFull = ReviewRow & { template_key: string | null; notes: string; state: ReturnType<typeof reviewState>; lastEvent: ReviewEvent | null };

const today = () => new Date().toISOString().slice(0, 10);

export function reviewEvents(systemId: number, reviewId?: number) {
  if (!reviewId) return systemRows<ReviewEvent>("reviewEvents", systemId, "r.system_id", (where, by) => `SELECT e.*, a.title AS artifact_title, u.display_name AS recorded_by_name${by ? ", r.system_id" : ""}
     FROM review_events e JOIN recurring_reviews r ON r.id = e.review_id LEFT JOIN artifacts a ON a.id = e.artifact_id LEFT JOIN users u ON u.id = e.recorded_by
     WHERE ${where} ORDER BY ${by}e.done_on DESC, e.id DESC`, true);
  return all<ReviewEvent>(
    `SELECT e.*, a.title AS artifact_title, u.display_name AS recorded_by_name FROM review_events e JOIN recurring_reviews r ON r.id = e.review_id
     LEFT JOIN artifacts a ON a.id = e.artifact_id LEFT JOIN users u ON u.id = e.recorded_by
     WHERE r.system_id = ? ${reviewId ? "AND r.id = ?" : ""} ORDER BY e.done_on DESC, e.id DESC`, ...(reviewId ? [systemId, reviewId] : [systemId]));
}

export function reviews(systemId: number): ReviewFull[] {
  const t = today();
  const events = reviewEvents(systemId);
  return systemRows<ReviewRow & { template_key: string | null; notes: string }>("recurringReviews", systemId, "system_id", (where, by) => `SELECT * FROM recurring_reviews WHERE ${where} ORDER BY ${by}active DESC, title`)
    .map((r) => ({ ...r, state: reviewState(r, t), lastEvent: events.find((e) => e.review_id === r.id) ?? null }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.state.due.localeCompare(b.state.due));
}

export function reviewSummary(systemId: number) {
  const list = reviews(systemId).filter((r) => r.active);
  const late = list.filter((r) => r.state.state === "Overdue");
  return { total: list.length, overdue: late.length, soon: list.filter((r) => r.state.state === "Due soon").length, overdueNames: late.map((r) => r.control_id ? controlAcronym(r.control_id) : r.title) };
}

/** Active reviews on all live systems, for reminder emails. */
export const allActiveReviews = () => all<ReviewRow & { system_id: number; system: string }>(
  "SELECT r.*, s.name AS system FROM recurring_reviews r JOIN systems s ON s.id = r.system_id WHERE r.active = 1 AND s.disposed_at IS NULL");

/** The recurring activity tied to a control (by bare control ID), with its suggested result. */
export function cadenceForControl(systemId: number, bare: string) {
  const r = get<ReviewRow>("SELECT * FROM recurring_reviews WHERE system_id = ? AND active = 1 AND control_id = ? ORDER BY id LIMIT 1", systemId, bare);
  if (!r) return null;
  const last = get<{ done_on: string; outcome: string }>("SELECT done_on, outcome FROM review_events WHERE review_id = ? ORDER BY done_on DESC, id DESC LIMIT 1", r.id) ?? null;
  return { review: r, ...controlCadence(r, last, today()) };
}

export type AcrossReview = ReviewRow & { template_key: string | null; system_id: number; system: string; acronym: string | null; state: ReturnType<typeof reviewState>; lastOutcome: string | null; lastOn: string | null };

/** Active recurring reviews on every live system the user can see, with their state and last recorded outcome (two queries), soonest due first. */
export function reviewsAcross(u: User, day = today()): AcrossReview[] {
  const ids = visibleSystemIds(u);
  const last = new Map<number, { outcome: string; done_on: string }>();
  for (const e of all<{ review_id: number; outcome: string; done_on: string }>(
    "SELECT e.review_id, e.outcome, e.done_on FROM review_events e JOIN (SELECT review_id, MAX(done_on || printf('%010d', id)) AS k FROM review_events GROUP BY review_id) l ON l.review_id = e.review_id AND l.k = e.done_on || printf('%010d', e.id)"))
    last.set(e.review_id, e);
  return all<ReviewRow & { template_key: string | null; system_id: number; system: string; acronym: string | null }>(
    "SELECT r.*, s.name AS system, s.acronym FROM recurring_reviews r JOIN systems s ON s.id = r.system_id WHERE r.active = 1 AND s.disposed_at IS NULL")
    .filter((r) => ids === "all" || ids.includes(r.system_id))
    .map((r) => ({ ...r, state: reviewState(r, day), lastOutcome: last.get(r.id)?.outcome ?? null, lastOn: last.get(r.id)?.done_on ?? null }))
    .sort((a, b) => a.state.due.localeCompare(b.state.due) || a.system.localeCompare(b.system) || a.title.localeCompare(b.title));
}
