// When each of a system's controls is next due for assessment, from its last assessment and its assessment frequency,
// for planning assessments: which controls fall due by a date, and how many come due each month. Pure: dates are
// ISO days ("2026-12-05"), compared as UTC.

export type DueRow = { control_id: string; included: number; last_assessed: string | null; assess_frequency_days: number };
export type DueState = "Never assessed" | "Overdue" | "Due" | "Current";

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => iso(Date.parse(day.slice(0, 10) + "T00:00:00Z") + n * DAY);

/** The day a control is next due: its last assessment plus its frequency; null when it has never been assessed. */
export const nextDue = (r: Pick<DueRow, "last_assessed" | "assess_frequency_days">): string | null =>
  r.last_assessed ? addDays(r.last_assessed, r.assess_frequency_days) : null;

/** Where a control stands on a day: never assessed, overdue (due before it), due within the window, or current. */
export function dueState(r: Pick<DueRow, "last_assessed" | "assess_frequency_days">, today: string, windowDays = 30): DueState {
  const d = nextDue(r);
  if (!d) return "Never assessed";
  if (d < today) return "Overdue";
  return d <= addDays(today, windowDays) ? "Due" : "Current";
}

/** Selected controls due by a day (inclusive), with those never assessed. */
export const dueBy = <T extends DueRow>(rows: T[], day: string): T[] =>
  rows.filter((r) => r.included && (!r.last_assessed || nextDue(r)! <= day));

export type Forecast = { neverAssessed: number; overdue: number; months: { month: string; due: number }[]; later: number };

/** Selected controls by when they come due: never assessed, overdue today, each of the next `months` calendar months (this month first), and later. */
export function forecast(rows: DueRow[], today: string, months = 12): Forecast {
  const f: Forecast = { neverAssessed: 0, overdue: 0, months: [], later: 0 };
  const first = new Date(today.slice(0, 7) + "-01T00:00:00Z");
  for (let i = 0; i < months; i++) { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + i); f.months.push({ month: d.toISOString().slice(0, 7), due: 0 }); }
  const idx = new Map(f.months.map((m, i) => [m.month, i]));
  for (const r of rows) {
    if (!r.included) continue;
    const d = nextDue(r);
    if (!d) { f.neverAssessed++; continue; }
    if (d < today) { f.overdue++; continue; }
    const i = idx.get(d.slice(0, 7));
    if (i === undefined) f.later++; else f.months[i].due++;
  }
  return f;
}
