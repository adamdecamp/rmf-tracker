// Incident handling and reporting (IR-4, IR-5, IR-6, IR-8): categories, stages, reporting deadlines. Pure.

/** DoD cyber incident and reportable event categories (CJCSM 6510.01B). */
export const CATEGORIES = [
  { cat: 0, name: "Training and exercises", kind: "Exercise" },
  { cat: 1, name: "Root-level intrusion", kind: "Incident" },
  { cat: 2, name: "User-level intrusion", kind: "Incident" },
  { cat: 3, name: "Unsuccessful activity attempt", kind: "Event" },
  { cat: 4, name: "Denial of service", kind: "Incident" },
  { cat: 5, name: "Non-compliance activity", kind: "Event" },
  { cat: 6, name: "Reconnaissance", kind: "Event" },
  { cat: 7, name: "Malicious logic", kind: "Incident" },
  { cat: 8, name: "Investigating", kind: "Event" },
  { cat: 9, name: "Explained anomaly", kind: "Event" },
] as const;
export const catName = (c: number) => { const x = CATEGORIES.find((k) => k.cat === c); return x ? `CAT ${c} — ${x.name}` : `CAT ${c}`; };

/**
 * Default hours from detection to the initial external report, per category. These are editable defaults, not a
 * mandate: set them to your CSSP's or component's requirements. 0 means no external report is required.
 */
export const DEFAULT_REPORT_HOURS: Record<number, number> = { 0: 0, 1: 1, 2: 1, 3: 24, 4: 1, 5: 24, 6: 24, 7: 1, 8: 24, 9: 0 };
/** A breach of personally identifiable information is reported within one hour, whatever the category (OMB M-17-12). */
export const PII_REPORT_HOURS = 1;

export function parseHours(json: string | undefined): Record<number, number> {
  const out = { ...DEFAULT_REPORT_HOURS };
  try {
    const v = json ? (JSON.parse(json) as Record<string, unknown>) : {};
    for (const [k, h] of Object.entries(v)) if (k in out && typeof h === "number" && h >= 0 && h <= 720) out[Number(k)] = h;
  } catch { /* defaults */ }
  return out;
}

export const STAGES = ["Detected", "Analyzing", "Contained", "Eradicated", "Recovered", "Closed"] as const;
export type Stage = (typeof STAGES)[number];
export const IMPACTS = ["Low", "Moderate", "High"] as const;

export type IncidentTimes = { category: number; pii: number; detected_at: string; reported_at: string | null };
export type ReportStatus = { required: boolean; due: string | null; state: "Not required" | "Reported on time" | "Reported late" | "Overdue" | "Due"; minutesLeft: number | null };

const ms = (t: string) => Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(t) ? `${t.replace(" ", "T")}Z` : t);

/** When the initial external report is due, and whether it was (or is being) met. */
export function reportStatus(i: IncidentTimes, hours: Record<number, number>, now: number): ReportStatus {
  const catHours = hours[i.category] ?? 0;
  const h = i.pii ? (catHours ? Math.min(catHours, PII_REPORT_HOURS) : PII_REPORT_HOURS) : catHours;
  if (!h) return { required: false, due: null, state: "Not required", minutesLeft: null };
  const dueMs = ms(i.detected_at) + h * 3_600_000;
  const due = new Date(dueMs).toISOString();
  if (i.reported_at) return { required: true, due, state: ms(i.reported_at) <= dueMs ? "Reported on time" : "Reported late", minutesLeft: null };
  const left = Math.floor((dueMs - now) / 60_000);
  return { required: true, due, state: left < 0 ? "Overdue" : "Due", minutesLeft: left };
}

/** What closing an incident needs (IR-4 c lessons learned): a root cause and lessons learned, and the report if one was required. */
export function closeProblem(i: { root_cause: string; lessons: string }, r: ReportStatus) {
  if (!i.root_cause.trim()) return "Record the root cause before closing.";
  if (!i.lessons.trim()) return "Record the lessons learned before closing (IR-4).";
  if (r.required && (r.state === "Overdue" || r.state === "Due")) return "Record the external report (time and reference) before closing.";
  return null;
}

export const isOpen = (stage: string) => stage !== "Closed";

export const reportTone = (state: string) => (state === "Overdue" || state === "Reported late" ? "bad" as const : state === "Due" ? "warn" as const : state === "Reported on time" ? "ok" as const : undefined);
export const timeLeft = (m: number | null) => (m == null ? "" : m >= 120 ? ` (${Math.floor(m / 60)} h left)` : ` (${m} min left)`);

/** Days an incident may stay open before it counts as long-open in the metrics. */
export const LONG_OPEN_DAYS = 30;
/**
 * One system's incident figures for the security metrics (and so for posture reports): over incidents detected in the
 * last 12 months, those that are incidents rather than events (CAT 1, 2, 4, 7), those that may involve PII, the required
 * external reports made on time out of those settled (made, or overdue); over open ones, incidents and those open more
 * than LONG_OPEN_DAYS; and over those closed in the last 12 months, the ones closed within LONG_OPEN_DAYS of detection.
 */
export type IncidentFacts = { recent: number; incidents: number; pii: number; reportsSettled: number; reportsOnTime: number; openIncidents: number; longOpen: number; closed: number; closedQuickly: number };
export function incidentFacts(rows: (IncidentTimes & { stage: string; closed_at: string | null })[], hours: Record<number, number>, now: number): IncidentFacts {
  const yearAgo = now - 365 * 86_400_000, long = LONG_OPEN_DAYS * 86_400_000;
  const isIncident = (c: number) => CATEGORIES.find((k) => k.cat === c)?.kind === "Incident";
  const recent = rows.filter((i) => ms(i.detected_at) >= yearAgo);
  const st = recent.map((i) => reportStatus(i, hours, now).state);
  const open = rows.filter((i) => isOpen(i.stage));
  const closed = rows.filter((i) => !isOpen(i.stage) && i.closed_at && ms(i.closed_at) >= yearAgo);
  return {
    recent: recent.length, incidents: recent.filter((i) => isIncident(i.category)).length, pii: recent.filter((i) => i.pii).length,
    reportsSettled: st.filter((s) => s === "Reported on time" || s === "Reported late" || s === "Overdue").length, reportsOnTime: st.filter((s) => s === "Reported on time").length,
    openIncidents: open.filter((i) => isIncident(i.category)).length, longOpen: open.filter((i) => now - ms(i.detected_at) > long).length,
    closed: closed.length, closedQuickly: closed.filter((i) => ms(i.closed_at!) - ms(i.detected_at) <= long).length,
  };
}
