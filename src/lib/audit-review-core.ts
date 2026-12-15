// Audit record review (AU-6): which audit entries since the last review deserve a reviewer's eyes, grouped so a
// person can read them in a few minutes, and when the next review is due. Pure: the server module reads the log.

import type { Reminder } from "./reminder-core.ts";

export type ReviewEntry = { id: number; at: string; user_id: number | null; username: string | null; system_id: number | null; action: string; details: string | null };

/** In the order a reviewer should read them. The first category whose pattern matches an action takes it. */
export const CATEGORIES = [
  { id: "audit", label: "Changes to the audit trail", why: "Retention, forwarding, archives and chain checks. Someone covering their tracks starts here (AU-9, AU-11).",
    test: /audit log|audit (archive|retention|forwarding|review)|archived audit|verified audit log chain/i },
  { id: "signin", label: "Failed and refused sign-ins", why: "Password guessing, stolen credentials, revoked certificates or a broken sign-in method (AC-7, IA-2).",
    test: /^(Login failed|Two-factor (set-up )?code refused|Password change refused|CAC\/PIV sign-in (for unregistered certificate|rejected)|Certificate found revoked|API request refused)|sign-in (refused|rejected|failed|could not start)/i },
  { id: "spill", label: "Possible spillage", why: "Text blocked or redacted for its classification markings (IR-9).", test: /spill/i },
  { id: "account", label: "Accounts, roles and credentials", why: "New accounts, role and privilege changes, two-factor and API tokens. Each should match an approved request (AC-2, AC-6).",
    test: /^(Created user|User |Updated user|Assigned (role|an external assessor)|Removed (role|organization role)|Granted (organization|unit) role|Account (created|linked)|Disabled (account|inactive account)|Turned (on|off) two-factor|Made new two-factor recovery codes|Signed in with a recovery code|(Created|Revoked) API token|Ended user sessions|Reassigned owned work|Recorded role appointment|Removed role appointment)/ },
  { id: "settings", label: "Security settings", why: "Sign-in, session, banner, module and integration settings (CM-3, CM-5).",
    test: /^(Updated .*(settings|policy|banner)|Changed (modules|API settings)|Set roles that need|(Saved|Removed) GRC pull settings|Reset ZT dataset)/ },
  { id: "failure", label: "Failures", why: "Backups, scheduled pulls and other jobs that failed (AU-5, CP-9).", test: /\bfailed\b/i },
  { id: "delete", label: "Deletions", why: "Records removed. Most are routine; look for many at once or by an unexpected person.", test: /^Deleted /, },
  { id: "export", label: "Exports and bulk reads", why: "Data taken out of the app. Look for large or unusual exports (AC-4, AU-6(3)).", test: /^(Exported |API: read )/ },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];

export function categorize(action: string): CategoryId | null {
  for (const c of CATEGORIES) if (c.test.test(action)) return c.id;
  return null;
}

/** Shown under each category; the rest are counted. */
export const SHOW_PER_CATEGORY = 50;
/** This many failed or refused attempts for one name in the period is called out by name. */
export const REPEAT_THRESHOLD = 5;
export const DEFAULT_EVERY_DAYS = 30;
export const MIN_EVERY_DAYS = 1, MAX_EVERY_DAYS = 365;

/** Who an entry was about: the actor, or for a failed sign-in the name that was typed. */
export function subjectOf(e: ReviewEntry): string {
  if (e.details) {
    try { const d = JSON.parse(e.details) as Record<string, unknown>; if (typeof d.username === "string" && d.username) return d.username; } catch { /* not JSON */ }
  }
  return e.username ?? "system";
}

export type Summary = {
  total: number; notable: number; fromId: number | null; toId: number | null; firstAt: string | null; lastAt: string | null;
  groups: { id: CategoryId; label: string; why: string; count: number; shown: ReviewEntry[] }[];
  repeated: { who: string; count: number; first: string; last: string }[];
  /** Notable entries the reviewer made: another administrator should look at these. */
  own: number;
  /** Actors other than "system" who did notable things, most first. */
  actors: { who: string; count: number }[];
};

/** `entries` in id order (oldest first). */
export function summarize(entries: ReviewEntry[], reviewerId: number | null): Summary {
  const by = new Map<CategoryId, ReviewEntry[]>();
  const fails = new Map<string, { count: number; first: string; last: string }>();
  const actors = new Map<string, number>();
  let own = 0, notable = 0;
  for (const e of entries) {
    const c = categorize(e.action);
    if (!c) continue;
    notable++;
    by.set(c, [...(by.get(c) ?? []), e]);
    if (reviewerId != null && e.user_id === reviewerId) own++;
    if (e.username && e.username !== "system") actors.set(e.username, (actors.get(e.username) ?? 0) + 1);
    if (c === "signin") {
      const who = subjectOf(e).toLowerCase();
      const f = fails.get(who);
      if (f) { f.count++; f.last = e.at; } else fails.set(who, { count: 1, first: e.at, last: e.at });
    }
  }
  return {
    total: entries.length, notable, own,
    fromId: entries[0]?.id ?? null, toId: entries.at(-1)?.id ?? null, firstAt: entries[0]?.at ?? null, lastAt: entries.at(-1)?.at ?? null,
    groups: CATEGORIES.filter((c) => by.has(c.id)).map((c) => {
      const rows = by.get(c.id)!;
      return { id: c.id, label: c.label, why: c.why, count: rows.length, shown: rows.slice(-SHOW_PER_CATEGORY).reverse() };
    }),
    repeated: [...fails].filter(([, f]) => f.count >= REPEAT_THRESHOLD).map(([who, f]) => ({ who, ...f })).sort((a, b) => b.count - a.count || a.who.localeCompare(b.who)),
    actors: [...actors].map(([who, count]) => ({ who, count })).sort((a, b) => b.count - a.count || a.who.localeCompare(b.who)).slice(0, 10),
  };
}

const dayMs = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) + n * dayMs).toISOString().slice(0, 10);

/** When the next review is due: `every` days after the last one, or now if there has never been one. */
export function reviewDue(lastAt: string | null, every: number, today: string): { state: "Never reviewed" | "Current" | "Due soon" | "Overdue"; due: string | null } {
  if (!lastAt) return { state: "Never reviewed", due: null };
  const due = addDays(lastAt, every);
  const left = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) / dayMs);
  return { state: left < 0 ? "Overdue" : left <= Math.min(7, Math.floor(every / 4)) ? "Due soon" : "Current", due };
}

export function clampEvery(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX_EVERY_DAYS, Math.max(MIN_EVERY_DAYS, n)) : DEFAULT_EVERY_DAYS;
}

/** Administrators hear when a review is overdue (or none was ever recorded) and the log has entries waiting. */
export function auditReviewReminder(lastAt: string | null, every: number, pending: number, admins: number[], today: string): Reminder | null {
  if (!admins.length || !pending) return null;
  const d = reviewDue(lastAt, every, today);
  if (d.state !== "Overdue" && d.state !== "Never reviewed") return null;
  return { system_id: 0, system: "Organization", kind: "Review", urgency: "Overdue", due: d.due, path: "/admin/audit/review", roles: [], users: admins,
    title: `${d.state === "Overdue" ? `The audit record review was due ${d.due}` : "No audit record review has been recorded"}: ${pending} audit entr${pending === 1 ? "y is" : "ies are"} waiting (AU-6).` };
}
