import "server-only";
// Audit record review (AU-6): the entries since the last review, grouped by audit-review-core.ts, and each review's sign-off.
// Administrators review; the review itself goes into the audit log, so the next review sees it.
import { q, getSetting, setSetting } from "./db";
import { audit, type User } from "./auth";
import { verifyAuditChain } from "./audit-chain";
import { summarize, reviewDue, clampEvery, DEFAULT_EVERY_DAYS, type ReviewEntry, type Summary } from "./audit-review-core";

export * from "./audit-review-core";

export type AuditReview = {
  id: number; reviewer_id: number | null; reviewer: string; from_id: number | null; to_id: number; entries: number; notable: number;
  counts: string; chain_ok: number; head_hash: string | null; notes: string; follow_up: string; reviewed_at: string;
};

export const REVIEW_ACTION = "Recorded audit record review";
export const everyDays = () => clampEvery(getSetting("audit_review_days") ?? DEFAULT_EVERY_DAYS);
export const lastReview = () => q.get<AuditReview>("SELECT * FROM audit_reviews ORDER BY to_id DESC, id DESC LIMIT 1");
export const reviewHistory = (limit = 24) => q.all<AuditReview>("SELECT * FROM audit_reviews ORDER BY id DESC LIMIT ?", limit);

/** Everything written after the last review, up to `upTo` (default: the newest entry now). */
export async function pendingEntries(upTo?: number): Promise<ReviewEntry[]> {
  const after = (await lastReview())?.to_id ?? 0;
  return q.all<ReviewEntry>(`SELECT id, at, user_id, username, system_id, action, details FROM audit_log WHERE id > ? ${upTo ? "AND id <= ?" : ""} ORDER BY id`, after, ...(upTo ? [upTo] : []));
}

export async function reviewState(reviewer: User | null, today = new Date().toISOString().slice(0, 10)) {
  const last = await lastReview();
  const entries = await pendingEntries();
  const every = everyDays();
  // Recording a review writes one entry; on its own that is nothing new to review.
  const nothingNew = entries.every((e) => e.action === REVIEW_ACTION);
  return { last, every, due: reviewDue(last?.reviewed_at ?? null, every, today), summary: summarize(entries, reviewer?.id ?? null), nothingNew };
}

/** Records a review of the entries after the last review up to `toId`, the newest entry the reviewer was shown. */
export async function recordReview(a: User, f: { toId: number; notes: string; followUp: string; needsFollowUp: boolean }): Promise<{ summary: Summary; chainOk: boolean }> {
  const notes = f.notes.trim().slice(0, 8000);
  const followUp = f.needsFollowUp ? f.followUp.trim().slice(0, 4000) : "";
  if (!notes) throw new Error("Say what you looked at and what you found, even if it was nothing unusual.");
  if (f.needsFollowUp && !followUp) throw new Error("Say what needs follow-up and who is doing it.");
  const last = await lastReview();
  const newest = (await q.get<{ id: number | null }>("SELECT max(id) id FROM audit_log"))?.id ?? 0;
  if (!(f.toId > (last?.to_id ?? 0) && f.toId <= newest)) throw new Error("Those entries were already reviewed, or the page is out of date. Reload it and review again.");
  const summary = summarize(await pendingEntries(f.toId), a.id);
  const chain = verifyAuditChain();
  const counts = Object.fromEntries(summary.groups.map((g) => [g.id, g.count]));
  const r = (await q.get<{ id: number }>("INSERT INTO audit_reviews(reviewer_id, reviewer, from_id, to_id, entries, notable, counts, chain_ok, head_hash, notes, follow_up) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id",
    a.id, a.display_name || a.username, summary.fromId, f.toId, summary.total, summary.notable, JSON.stringify(counts), chain.ok ? 1 : 0, chain.head ?? null, notes, followUp))!;
  audit(a, REVIEW_ACTION, { entity: "audit_review", id: r.id,
    details: { from_id: summary.fromId, to_id: f.toId, entries: summary.total, notable: summary.notable, own: summary.own, chain_ok: chain.ok, follow_up: !!followUp } });
  return { summary, chainOk: chain.ok };
}

export function saveReviewEvery(a: User, days: unknown) {
  const n = clampEvery(days);
  setSetting("audit_review_days", String(n));
  audit(a, "Updated audit review settings", { details: { every_days: n } });
  return n;
}
