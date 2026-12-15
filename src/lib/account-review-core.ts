// Account management (AC-2): inactivity disabling (AC-2(3)) and periodic account reviews (AC-2 j). Pure.

export type Account = {
  id: number; username: string; display_name: string; email: string | null; is_admin: number; active: number;
  created_at: string; last_login_at: string | null; reenabled_at: string | null; inactivity_exempt: number; roles: string | null;
};
export type Decision = "keep" | "disable";

export const INACTIVE_MIN_DAYS = 1;
export const INACTIVE_MAX_DAYS = 365;
export const REVIEW_MONTHS = [1, 3, 6, 12] as const;

/** Timestamps are stored as "YYYY-MM-DD HH:MM:SS" (SQLite) or ISO; normalize so they compare as text. */
export const norm = (t: string | null | undefined) => (t ? t.slice(0, 19).replace("T", " ") : "");

/** The latest of sign-in, creation and re-enabling: an account re-enabled by an administrator gets a fresh period. */
export function lastActivity(a: Pick<Account, "created_at" | "last_login_at" | "reenabled_at">) {
  return [a.last_login_at, a.created_at, a.reenabled_at].map(norm).filter(Boolean).sort().pop() ?? "";
}

export const daysSince = (t: string, now: Date) => (t ? Math.floor((now.getTime() - Date.parse(`${t.replace(" ", "T")}Z`)) / 86_400_000) : Infinity);

/**
 * Active accounts with no activity for `days` days that should be disabled now. Exempt accounts (for example an
 * emergency account) are skipped, and the last active administrator is never disabled: if every active administrator
 * is inactive, the most recently active one is kept.
 */
export function inactiveToDisable(accounts: Account[], now: Date, days: number): Account[] {
  const stale = accounts.filter((a) => a.active && !a.inactivity_exempt && daysSince(lastActivity(a), now) >= days);
  const staleIds = new Set(stale.map((a) => a.id));
  const admins = accounts.filter((a) => a.active && a.is_admin);
  if (admins.length && admins.every((a) => staleIds.has(a.id))) {
    const keep = admins.sort((x, y) => lastActivity(y).localeCompare(lastActivity(x)))[0];
    return stale.filter((a) => a.id !== keep?.id);
  }
  return stale;
}

/** Next review date: `months` after the last review (or now, if none yet), as YYYY-MM-DD. */
export function reviewDue(lastReviewAt: string | null, months: number, now: Date) {
  if (!lastReviewAt) return { due: now.toISOString().slice(0, 10), overdue: true, never: true };
  const d = new Date(`${norm(lastReviewAt).slice(0, 10)}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  const due = d.toISOString().slice(0, 10);
  return { due, overdue: now.toISOString().slice(0, 10) > due, never: false };
}

export type ReviewLine = { user_id: number; username: string; display_name: string; is_admin: number; roles: string | null; last_activity: string; decision: Decision; note: string };

/**
 * Check a submitted review: every active account needs a decision, the reviewer cannot disable themselves, and at least
 * one active administrator must remain. Returns the review lines or the first problem.
 */
export function checkReview(accounts: Account[], decisions: Map<number, { decision: string; note: string }>, reviewerId: number): { lines?: ReviewLine[]; error?: string } {
  const active = accounts.filter((a) => a.active);
  if (!active.length) return { error: "There are no active accounts to review." };
  const lines: ReviewLine[] = [];
  for (const a of active) {
    const d = decisions.get(a.id);
    if (!d || (d.decision !== "keep" && d.decision !== "disable")) return { error: `Choose Keep or Disable for ${a.display_name} (${a.username}).` };
    if (d.decision === "disable" && a.id === reviewerId) return { error: "You cannot disable your own account in a review." };
    if (d.decision === "disable" && !d.note.trim()) return { error: `Give a reason for disabling ${a.display_name} (${a.username}).` };
    lines.push({ user_id: a.id, username: a.username, display_name: a.display_name, is_admin: a.is_admin, roles: a.roles, last_activity: lastActivity(a), decision: d.decision, note: d.note.trim().slice(0, 500) });
  }
  if (!lines.some((l) => l.is_admin && l.decision === "keep")) return { error: "At least one active administrator must be kept." };
  return { lines };
}

export const REVIEW_CSV_HEAD = ["Username", "Name", "Administrator", "System roles", "Last activity (UTC)", "Decision", "Note"];
export const reviewCsvRow = (l: ReviewLine) => [l.username, l.display_name, l.is_admin ? "Yes" : "No", l.roles ?? "", l.last_activity, l.decision === "keep" ? "Keep" : "Disable", l.note];
