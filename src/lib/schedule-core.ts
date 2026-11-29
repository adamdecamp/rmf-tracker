// RMF schedule (ATO timeline): planned, baseline and actual dates for the milestones of one authorization cycle,
// slip against the baseline, and a forecast decision date. Pure.

export type Std = { key: string; title: string; task: string; offset: number; event?: EventKind };
export type EventKind = "categorization" | "ssp" | "sap" | "assessment" | "package" | "decision";

/** Standard milestones, with default offsets in days before the target authorization decision. */
export const STANDARD: Std[] = [
  { key: "categorized", title: "Categorization approved", task: "C-3", offset: 270, event: "categorization" },
  { key: "ssp", title: "Security and privacy plan approved", task: "S-6", offset: 210, event: "ssp" },
  { key: "implemented", title: "Controls implemented", task: "I-2", offset: 150 },
  { key: "sap", title: "Assessment plan approved", task: "A-2", offset: 120, event: "sap" },
  { key: "assessed", title: "Assessment complete (SAR)", task: "A-4", offset: 60, event: "assessment" },
  { key: "package", title: "Package submitted to the AO", task: "R-1", offset: 30, event: "package" },
  { key: "decision", title: "Authorization decision", task: "R-4", offset: 0, event: "decision" },
];
export const DUE_SOON_DAYS = 14;

export type Milestone = { key: string; title: string; planned: string | null; baseline: string | null; actual: string | null; detected?: string | null };
export type Event = { kind: EventKind; date: string };

const DAY = 86400000;
export const diff = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / DAY);
export const addDays = (d: string, n: number) => new Date(Date.parse(d.slice(0, 10)) + n * DAY).toISOString().slice(0, 10);

/** The first event of the milestone's kind on or after the cycle start (later events belong to later cycles only if they re-occur). */
export function detect(key: string, events: Event[], cycleStart: string | null): string | null {
  const std = STANDARD.find((s) => s.key === key);
  if (!std?.event) return null;
  const hits = events.filter((e) => e.kind === std.event && (!cycleStart || e.date.slice(0, 10) >= cycleStart)).map((e) => e.date.slice(0, 10)).sort();
  return hits[0] ?? null;
}

/** The date that counts as done: a recorded actual wins over one detected from the app's records. */
export const doneOn = (m: Milestone) => m.actual ?? m.detected ?? null;

export type MState = "Done" | "Late" | "Due soon" | "Planned" | "Unplanned";
export function stateOf(m: Milestone, today: string): { state: MState; slip: number | null; late: number | null } {
  const done = doneOn(m);
  const slip = m.planned && m.baseline ? diff(m.baseline, m.planned) : null;
  if (done) return { state: "Done", slip, late: m.planned ? Math.max(0, diff(m.planned, done)) : null };
  if (!m.planned) return { state: "Unplanned", slip, late: null };
  const d = diff(today, m.planned);
  if (d < 0) return { state: "Late", slip, late: -d };
  return { state: d <= DUE_SOON_DAYS ? "Due soon" : "Planned", slip, late: null };
}

/** Plan every standard milestone back from a target decision date; existing planned dates are kept unless `replace`. */
export function generate(target: string, existing: Milestone[], replace: boolean): Milestone[] {
  return STANDARD.map((s) => {
    const cur = existing.find((m) => m.key === s.key);
    const planned = replace || !cur?.planned ? addDays(target, -s.offset) : cur.planned;
    return { key: s.key, title: s.title, planned, baseline: cur?.baseline ?? planned, actual: cur?.actual ?? null, detected: cur?.detected ?? null };
  });
}

/**
 * Forecast the decision: its planned date pushed back by the worst lateness among milestones not yet done.
 * Returns null when no decision date is planned.
 */
export function forecast(ms: Milestone[], today: string) {
  const dec = ms.find((m) => m.key === "decision");
  if (!dec) return null;
  if (doneOn(dec)) return { date: doneOn(dec)!, shift: 0, done: true };
  if (!dec.planned) return null;
  const shift = Math.max(0, ...ms.filter((m) => !doneOn(m) && m.planned && m.planned < today).map((m) => diff(m.planned!, today)));
  return { date: addDays(dec.planned, shift), shift, done: false };
}

export type Flag = { level: "red" | "amber"; text: string };
/** What needs attention: late milestones, slip against the baseline, and a forecast past the current ATO's expiry. */
export function scheduleFlags(ms: Milestone[], today: string, atoExpiration: string | null): Flag[] {
  const out: Flag[] = [];
  const late = ms.filter((m) => stateOf(m, today).state === "Late");
  if (late.length) out.push({ level: "amber", text: `${late.length} milestone(s) late: ${late.map((m) => m.title).join(", ")}` });
  const f = forecast(ms, today);
  if (f && !f.done && atoExpiration && f.date > atoExpiration) out.push({ level: "red", text: `Forecast authorization decision ${f.date} is after the current authorization expires (${atoExpiration}).` });
  const dec = ms.find((m) => m.key === "decision");
  if (dec?.baseline && f && !f.done && diff(dec.baseline, f.date) > 30) out.push({ level: "amber", text: `Decision forecast has slipped ${diff(dec.baseline, f.date)} days from the baseline (${dec.baseline}).` });
  return out;
}

export function planProblem(ms: { key: string; title: string; planned: string | null; actual: string | null }[], today: string) {
  for (const m of ms) {
    if (!m.title.trim()) return "Every milestone needs a title.";
    if (m.actual && m.actual > today) return `${m.title}: the actual date is in the future.`;
  }
  return null;
}
