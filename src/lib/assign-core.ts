// Named owners for POA&M items and controls, and what each person owns that needs attention. Pure.

export const DUE_SOON_DAYS = 14;
const days = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);

/** An owner must be an active user with a working role (not read-only) on the system. */
export function ownerProblem(x: { exists: boolean; active: boolean; roles: string[] }) {
  if (!x.exists) return "Choose a person.";
  if (!x.active) return "That account is disabled.";
  if (!x.roles.some((r) => r !== "VIEW")) return "The owner needs a role on this system other than read-only.";
  return null;
}

export type PoamState = "Late" | "Milestone overdue" | "Due soon" | "Open" | "No date";
/** An item past its date is late; otherwise an overdue milestone comes before being due soon. */
export function poamState(p: { scheduled_completion: string | null; ms_overdue?: number }, today: string): PoamState {
  const d = p.scheduled_completion ? days(today, p.scheduled_completion) : null;
  if (d != null && d < 0) return "Late";
  if (p.ms_overdue) return "Milestone overdue";
  return d == null ? "No date" : d <= DUE_SOON_DAYS ? "Due soon" : "Open";
}

export type ControlNeed = "Past planned date" | "Not implemented" | "Assessment overdue" | "Never assessed" | null;
/** What, if anything, a control owner needs to do: implement it first, then keep its assessment current. */
export function controlNeed(c: { impl: string; assess: string; last_assessed: string | null; assess_frequency_days: number; planned_date?: string | null; control_type?: string }, today: string): ControlNeed {
  if (["Planned", "Partially Implemented", "Not Implemented"].includes(c.impl)) return c.control_type !== "Common" && c.planned_date && c.planned_date.slice(0, 10) < today ? "Past planned date" : "Not implemented";
  if (c.impl === "Not Applicable") return null;
  if (!c.last_assessed) return c.assess === "Not Assessed" ? "Never assessed" : null;
  return days(c.last_assessed, today) > c.assess_frequency_days ? "Assessment overdue" : null;
}

export type FindingState = "Late" | "Due soon" | "Open" | "No date" | "Verify" | "Exception" | "Exception expiring" | "Exception expired";
/** Where an owned security tool finding stands: overdue or due soon, waiting for verification, or under an exception and when it lapses. */
export function findingState(f: { status: string; due_date: string | null; exception_until: string | null }, today: string): FindingState {
  if (f.status === "Exception") {
    if (!f.exception_until) return "Exception";
    const d = days(today, f.exception_until);
    return d < 0 ? "Exception expired" : d <= DUE_SOON_DAYS ? "Exception expiring" : "Exception";
  }
  if (f.status === "Fixed - pending verification") return "Verify";
  if (!f.due_date) return "No date";
  const d = days(today, f.due_date);
  return d < 0 ? "Late" : d <= DUE_SOON_DAYS ? "Due soon" : "Open";
}
/** Finding states that count toward "needs attention now". */
export const FINDING_ATTENTION = new Set<FindingState>(["Late", "Due soon", "Exception expiring", "Exception expired"]);

export const ORDER: Record<string, number> = { Late: 0, "Milestone overdue": 1, "Due soon": 1, "No date": 2, Open: 3, "Past planned date": 0, "Not implemented": 0, "Assessment overdue": 1, "Never assessed": 2,
  "Exception expired": 0, "Exception expiring": 1, Verify: 2, Exception: 3 };
