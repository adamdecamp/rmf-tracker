// Control implementation plans (PL-2, CA-5): when each control not yet implemented is planned to be, and which are past
// that date or have none. Inherited (common) controls are left to their provider. Pure: dates are ISO days.
import type { Reminder } from "./reminder-core.ts";

export const PENDING = ["Planned", "Partially Implemented", "Not Implemented"];
export const SOON_DAYS = 30;
export type PlanState = "Late" | "Due soon" | "Scheduled" | "No date";
export type PlanRow = { label: string; included: number; control_type: string; impl_status: string; planned_date: string | null };

const addDays = (day: string, n: number) => new Date(Date.parse(day.slice(0, 10) + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

/** Where a control's implementation plan stands; null when it is implemented, not applicable, tailored out or inherited. */
export function planState(r: Omit<PlanRow, "label">, today: string): PlanState | null {
  if (!r.included || r.control_type === "Common" || !PENDING.includes(r.impl_status)) return null;
  if (!r.planned_date) return "No date";
  const d = r.planned_date.slice(0, 10);
  return d < today ? "Late" : d <= addDays(today, SOON_DAYS) ? "Due soon" : "Scheduled";
}

export const planTone = (s: PlanState) => (s === "Late" ? "bad" : s === "Due soon" || s === "No date" ? "warn" : "info");

export type PlanSummary = { pending: number; late: string[]; dueSoon: string[]; noDate: string[]; scheduled: number };
/** A system's controls not yet implemented, by plan state; late, due-soon and undated ones by label. */
export function planSummary(rows: PlanRow[], today: string): PlanSummary {
  const out: PlanSummary = { pending: 0, late: [], dueSoon: [], noDate: [], scheduled: 0 };
  for (const r of rows) {
    const s = planState(r, today);
    if (!s) continue;
    out.pending++;
    if (s === "Late") out.late.push(r.label); else if (s === "Due soon") out.dueSoon.push(r.label); else if (s === "No date") out.noDate.push(r.label); else out.scheduled++;
  }
  return out;
}

const names = (xs: string[], n = 8) => xs.slice(0, n).join(", ") + (xs.length > n ? ", …" : "");

/** One digest reminder per system, for the ISSO, ISSM and system owner, when controls are past their planned implementation date or due within 30 days. */
export function planReminder(s: { id: number; name: string }, p: PlanSummary): Reminder | null {
  if (!p.late.length && !p.dueSoon.length) return null;
  const parts = [p.late.length && `${p.late.length} control(s) past their planned implementation date (${names(p.late)})`, p.dueSoon.length && `${p.dueSoon.length} planned within ${SOON_DAYS} days (${names(p.dueSoon)})`].filter(Boolean);
  return {
    system_id: s.id, system: s.name, kind: "Schedule", urgency: p.late.length ? "Overdue" : "Due soon", due: null,
    path: `/systems/${s.id}/controls?plan=${p.late.length ? "late" : "soon"}`, roles: ["ISSO", "ISSM", "SO"],
    title: `${parts.join("; ")}. Implement them or set a new planned date (with a POA&M item where a weakness remains).`,
  };
}
