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
  const t = forecastTally(today, months);
  for (const r of rows) if (r.included) t.add(r.last_assessed ? dueDayMs(r.last_assessed, r.assess_frequency_days) : null);
  return t.f;
}

/** The UTC midnight a control is next due, in milliseconds: the day of its last assessment plus its frequency. */
export const dueDayMs = (lastAssessed: string, frequencyDays: number) => Date.parse(lastAssessed.slice(0, 10) + "T00:00:00Z") + frequencyDays * DAY;

/** A forecast filled one control at a time from its due day in milliseconds (null: never assessed), so a caller already
 * walking the controls (systemStats, for every system in the portfolio) pays arithmetic only. */
export function forecastTally(today: string, months = 12) {
  const f: Forecast = { neverAssessed: 0, overdue: 0, months: [], later: 0 };
  const first = new Date(today.slice(0, 7) + "-01T00:00:00Z"), starts: number[] = [];
  for (let i = 0; i <= months; i++) { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + i); starts.push(d.getTime()); if (i < months) f.months.push({ month: d.toISOString().slice(0, 7), due: 0 }); }
  const today0 = Date.parse(today.slice(0, 10) + "T00:00:00Z");
  return {
    f, today0,
    add(due: number | null) {
      if (due === null) { f.neverAssessed++; return; }
      if (due < today0) { f.overdue++; return; }
      // starts has months + 1 entries, so the fallbacks below never apply.
      if (due >= (starts[months] ?? Infinity)) { f.later++; return; }
      let i = 0;
      while (due >= (starts[i + 1] ?? Infinity)) i++;
      const slot = f.months[i];
      if (slot) slot.due++;
    },
  };
}

/** Forecasts added together (systems in a portfolio), on the same months. */
export function sumForecasts(fs: Forecast[], today: string, months = 12): Forecast {
  const t = forecast([], today, months);
  for (const f of fs) {
    t.neverAssessed += f.neverAssessed; t.overdue += f.overdue; t.later += f.later;
    f.months.forEach((m, i) => { if (t.months[i]?.month === m.month) t.months[i].due += m.due; else t.later += m.due; });
  }
  return t;
}

/** One digest reminder per system, for the SCA and ISSM, when selected controls are overdue for assessment or due within the window.
 * Controls never assessed are left to the initial assessment. Null when none are. */
export function assessDueReminder(s: { id: number; name: string }, rows: (DueRow & { label?: string })[], today: string, windowDays = 30) {
  const live = rows.filter((r) => r.included && r.last_assessed);
  const overdue = live.filter((r) => dueState(r, today, windowDays) === "Overdue"), soon = live.filter((r) => dueState(r, today, windowDays) === "Due");
  if (!overdue.length && !soon.length) return null;
  const first = [...overdue, ...soon].map((r) => nextDue(r)!).sort()[0];
  const names = (xs: typeof live) => xs.slice(0, 8).map((r) => r.label ?? r.control_id.toUpperCase()).join(", ") + (xs.length > 8 ? ", …" : "");
  const parts = [overdue.length && `${overdue.length} control(s) overdue for assessment (${names(overdue)})`, soon.length && `${soon.length} due within ${windowDays} days (${names(soon)})`].filter(Boolean);
  return {
    system_id: s.id, system: s.name, kind: "Assessment" as const, urgency: overdue.length ? "Overdue" as const : "Due soon" as const, due: first,
    path: `/systems/${s.id}/assess`, roles: ["SCA", "ISSM"],
    title: `${parts.join("; ")}. Plan an assessment for the controls due by its end date.`,
  };
}

