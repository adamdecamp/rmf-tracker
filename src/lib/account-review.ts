import "server-only";
import { all, get, getSetting, run, tx } from "./db";
import { audit, type User } from "./auth";
import { runDue } from "./reminder-core";
import { inactiveToDisable, reviewDue, checkReview, lastActivity, INACTIVE_MIN_DAYS, INACTIVE_MAX_DAYS, REVIEW_MONTHS, type Account, type ReviewLine } from "./account-review-core";
export * from "./account-review-core";

export function accountSettings() {
  const d = Number(getSetting("inactive_days"));
  const m = Number(getSetting("account_review_months"));
  return {
    inactiveDays: Number.isInteger(d) && d >= INACTIVE_MIN_DAYS && d <= INACTIVE_MAX_DAYS ? d : null,
    reviewMonths: (REVIEW_MONTHS as readonly number[]).includes(m) ? m : 3,
    lastRun: getSetting("inactive_last_run") || null,
  };
}

export function accounts(): Account[] {
  return all<Account>(
    `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.active, u.created_at, u.last_login_at, u.reenabled_at, u.inactivity_exempt,
      (SELECT string_agg(r.role || '@' || s.name, ', ') FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN systems s ON s.id = r.system_id WHERE r.user_id = u.id) AS roles
     FROM users u ORDER BY u.display_name COLLATE NOCASE`);
}

/** Disable accounts inactive for the configured period (AC-2(3)). Each one is audited and its sessions end. */
export function runInactivity(trigger: "Scheduled" | "Manual", actor: User | null, now = new Date()) {
  const cfg = accountSettings();
  if (!cfg.inactiveDays) return [];
  const list = inactiveToDisable(accounts(), now, cfg.inactiveDays);
  const reason = `No activity for ${cfg.inactiveDays}+ days`;
  for (const a of list) {
    tx(() => {
      run("UPDATE users SET active = 0, disabled_reason = ? WHERE id = ? AND active = 1", reason, a.id);
      run("DELETE FROM sessions WHERE user_id = ?", a.id);
    });
    audit(actor, `Disabled inactive account (${trigger.toLowerCase()})`, { entity: "user", id: a.username, details: { last_activity: lastActivity(a), inactive_days: cfg.inactiveDays, admin: !!a.is_admin } });
  }
  return list;
}

export type ReviewRow = { id: number; at: string; reviewer_id: number | null; reviewer: string; accounts: number; kept: number; disabled: number; notes: string; lines: string };
export const listReviews = (limit = 20) => all<ReviewRow>("SELECT * FROM account_reviews ORDER BY id DESC LIMIT ?", limit);
export const reviewById = (id: number) => get<ReviewRow>("SELECT * FROM account_reviews WHERE id = ?", id);
export const reviewLines = (r: ReviewRow) => { try { return JSON.parse(r.lines) as ReviewLine[]; } catch { return []; } };

export function reviewStatus(now = new Date()) {
  const last = get<{ at: string }>("SELECT at FROM account_reviews ORDER BY id DESC LIMIT 1")?.at ?? null;
  return { last, ...reviewDue(last, accountSettings().reviewMonths, now) };
}

/** Record an account review (AC-2 j) and disable the accounts marked for it, in one transaction. */
export function submitReview(reviewer: User, decisions: Map<number, { decision: string; note: string }>, notes: string) {
  const r = checkReview(accounts(), decisions, reviewer.id);
  if (r.error) throw new Error(r.error);
  const lines = r.lines!;
  const disable = lines.filter((l) => l.decision === "disable");
  const id = tx(() => {
    const ins = run("INSERT INTO account_reviews(reviewer_id, reviewer, accounts, kept, disabled, notes, lines) VALUES (?,?,?,?,?,?,?)",
      reviewer.id, reviewer.username, lines.length, lines.length - disable.length, disable.length, notes.trim().slice(0, 2000), JSON.stringify(lines));
    for (const l of disable) {
      run("UPDATE users SET active = 0, disabled_reason = ? WHERE id = ?", `Account review: ${l.note}`.slice(0, 300), l.user_id);
      run("DELETE FROM sessions WHERE user_id = ?", l.user_id);
    }
    return Number(ins.lastInsertRowid);
  });
  for (const l of disable) audit(reviewer, "Disabled account in account review", { entity: "user", id: l.username, details: { review: id, reason: l.note } });
  audit(reviewer, "Completed account review", { entity: "account_review", id, details: { accounts: lines.length, kept: lines.length - disable.length, disabled: disable.map((l) => l.username) } });
  return { id, accounts: lines.length, disabled: disable.length };
}

/* ---------- scheduler: inactivity check once a day after 02:00 server time ---------- */

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function tick() {
  try {
    const cfg = accountSettings();
    if (!cfg.inactiveDays) return;
    const now = new Date();
    if (!runDue("Daily", 2, now, cfg.lastRun)) return;
    const day = localDay(now);
    run("INSERT INTO settings(key, value) VALUES ('inactive_last_run', '') ON CONFLICT DO NOTHING");
    if (!Number(run("UPDATE settings SET value = ? WHERE key = 'inactive_last_run' AND value <> ?", day, day).changes)) return;
    runInactivity("Scheduled", null, now);
  } catch (e) {
    console.error("[accounts]", e instanceof Error ? e.message : e);
  }
}

type G = typeof globalThis & { __rmfAccountTimer?: NodeJS.Timeout };
export function ensureAccountScheduler() {
  const g = globalThis as G;
  if (g.__rmfAccountTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfAccountTimer = setInterval(tick, 30 * 60_000);
  g.__rmfAccountTimer.unref?.();
  setTimeout(tick, 75_000).unref?.();
}
