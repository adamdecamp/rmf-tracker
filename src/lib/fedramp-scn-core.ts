// FedRAMP Significant Change Notifications (SCN rules of the Consolidated Rules for 2026) for a change request: the
// evaluation SCN-CSO-EVA asks for, the notices each type needs with their deadlines, and the notification as JSON shaped by
// FedRAMP's draft schema fedramp-significant-change-notifications-schema-2026-06-24.json ($schemaVersion 0.1.3). Pure.
import { isOneOf } from "./guards-core.ts";
import { isDate } from "./accred-core.ts";

export const SCN_TYPES = ["Not significant", "Routine recurring", "Adaptive", "Transformative", "Certification class change"] as const;
export type ScnType = (typeof SCN_TYPES)[number];
export const SCN_TYPE_NOTE: Record<ScnType, string> = {
  "Not significant": "Not likely to substantively affect the security or privacy posture (FRD-SGC); the SCN rules don't apply.",
  "Routine recurring": "Recurs regularly in operations or vulnerability response (FRD-RTR); exempt from notification (SCN-RTR-NNR).",
  Adaptive: "Doesn't routinely recur and introduces no substantive risk needing in-depth assessment (FRD-ADP); notify within 10 business days after finishing (SCN-ADP-NTF).",
  Transformative: "Introduces substantive risk likely to affect existing risk determinations, assessed in depth (FRD-TRF); notices before and after (SCN-TRF).",
  "Certification class change": "Likely to change the certification class (FRD-CCC): needs a new assessment and can't be made under the SCN rules (SCN-CSO-EVA).",
};

export type ScnNotice = "initial" | "final" | "finished" | "verified" | "docs";
export type Scn = {
  type: ScnType | ""; explanation: string; reason: string; customerImpact: string; relatedVulnerability: string; assessor: string;
  plan: string; plannedStart: string | null; plannedCompletion: string | null; newRisks: string; approver: string;
  sent: Partial<Record<ScnNotice, string>>;
};
export const EMPTY_SCN: Scn = { type: "", explanation: "", reason: "", customerImpact: "", relatedVulnerability: "", assessor: "", plan: "", plannedStart: null, plannedCompletion: null, newRisks: "", approver: "", sent: {} };

export function parseScn(json: string | null | undefined): Scn {
  try { const o = JSON.parse(json || "{}"); return { ...EMPTY_SCN, ...o, sent: { ...(o.sent ?? {}) } }; } catch { return { ...EMPTY_SCN, sent: {} }; }
}

/** A problem with an evaluation, or null. Notifiable types need the explanation, description of reason and impact, and a plan. */
export function scnProblem(s: Scn): string | null {
  if (s.type && !isOneOf(SCN_TYPES, s.type)) return "Unknown significant change type.";
  for (const d of [s.plannedStart, s.plannedCompletion, ...Object.values(s.sent)]) if (d && !isDate(d)) return "Enter dates as dates.";
  if (s.plannedStart && s.plannedCompletion && s.plannedCompletion < s.plannedStart) return "Planned completion is before the planned start.";
  if (s.type && !s.explanation.trim()) return "Explain why the change is this type (SCN-CSO-EVA).";
  return null;
}

/* ---------- Business days ---------- */
// The rules count notice periods in business days without defining them. RAMP counts Monday to Friday, skipping the federal
// holidays of 5 U.S.C. 6103 on their observed day (a Saturday holiday is observed Friday, a Sunday one Monday).

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const nthWeekday = (y: number, m: number, wd: number, n: number) => { const f = utc(y, m, 1); return utc(y, m, 1 + ((wd - f.getUTCDay() + 7) % 7) + 7 * (n - 1)); };
const lastWeekday = (y: number, m: number, wd: number) => { const l = utc(y, m + 1, 0); return utc(y, m, l.getUTCDate() - ((l.getUTCDay() - wd + 7) % 7)); };
const observed = (d: Date) => (d.getUTCDay() === 6 ? utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 1) : d.getUTCDay() === 0 ? utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) : d);

/** Observed federal holidays (5 U.S.C. 6103) in a year, as ISO dates. Inauguration Day (Washington, DC area only) isn't included. */
export function federalHolidays(y: number): Set<string> {
  const fixed = [utc(y, 0, 1), utc(y, 5, 19), utc(y, 6, 4), utc(y, 10, 11), utc(y, 11, 25)].map(observed);
  const floating = [nthWeekday(y, 0, 1, 3), nthWeekday(y, 1, 1, 3), lastWeekday(y, 4, 1), nthWeekday(y, 8, 1, 1), nthWeekday(y, 9, 1, 2), nthWeekday(y, 10, 4, 4)];
  // New Year's Day of the next year can be observed on December 31.
  const nextNy = observed(utc(y + 1, 0, 1));
  return new Set([...fixed, ...floating, ...(nextNy.getUTCFullYear() === y ? [nextNy] : [])].map(iso));
}
const isBizDay = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !federalHolidays(d.getUTCFullYear()).has(iso(d));

/** The date n business days after (n > 0) or before (n < 0) a date. */
export function addBizDays(date: string, n: number): string {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  let t = utc(y, m - 1, d), left = Math.abs(n);
  const step = n < 0 ? -1 : 1;
  while (left > 0) { t = utc(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + step); if (isBizDay(t)) left--; }
  return iso(t);
}

/* ---------- Notices and deadlines ---------- */

export type ScnDue = { key: ScnNotice; rule: string; label: string; due: string | null; sent: string | null; state: "Sent" | "Waiting" | "Due" | "Overdue" | "Retroactive"; note: string };

/**
 * The notices the change's type needs, with their deadlines from the planned start, implementation and verification dates.
 * Emergency changes may skip the advance notices and provide them afterward (SCN-CSO-EMG).
 */
export function scnSchedule(s: Scn, c: { implemented_at: string | null; verified_at: string | null; emergency: boolean }, today: string): ScnDue[] {
  const mk = (key: ScnNotice, rule: string, label: string, due: string | null, before: boolean): ScnDue => {
    const sent = s.sent[key] ?? null;
    if (sent) return { key, rule, label, due, sent, state: "Sent", note: "" };
    if (before && c.emergency) return { key, rule, label, due, sent, state: "Retroactive", note: "Emergency change: may be provided afterward (SCN-CSO-EMG)." };
    if (!due) return { key, rule, label, due, sent, state: "Waiting", note: before ? "Record the planned start to date this notice." : "Dated once that step is recorded." };
    return { key, rule, label, due, sent, state: today > due ? "Overdue" : "Due", note: "" };
  };
  const done = c.implemented_at?.slice(0, 10) ?? null, ver = c.verified_at?.slice(0, 10) ?? null;
  if (s.type === "Adaptive") return [mk("finished", "SCN-ADP-NTF", "Notice after finishing, with any new risks", done ? addBizDays(done, 10) : null, false)];
  if (s.type === "Transformative") return [
    mk("initial", "SCN-TRF-NIP", "Initial plans, with likely security impacts (at least 30 business days before starting)", s.plannedStart ? addBizDays(s.plannedStart, -30) : null, true),
    mk("final", "SCN-TRF-NFP", "Final plans (at least 10 business days before starting)", s.plannedStart ? addBizDays(s.plannedStart, -10) : null, true),
    mk("finished", "SCN-TRF-NAF", "Notice after finishing (within 5 business days)", done ? addBizDays(done, 5) : null, false),
    mk("verified", "SCN-TRF-NAV", "Notice after verification and assessment, with new risks and the assessment report (within 5 business days)", ver ? addBizDays(ver, 5) : null, false),
    mk("docs", "SCN-TRF-UPD", "Updated service documentation published (within 30 business days after finishing)", done ? addBizDays(done, 30) : null, false),
  ];
  return [];
}

/* ---------- The notification as JSON ---------- */

/** The notification for an adaptive or transformative change; null for other types, which aren't notified this way. */
export function buildScn(s: Scn, c: { title: string; description: string; analysis: string; affected: string[] }, cpoUri: string) {
  if (s.type !== "Adaptive" && s.type !== "Transformative") return null;
  const t = (v: string) => v.trim();
  const desc = [t(c.title), t(c.description)].filter(Boolean).join(": ");
  const impact = [t(s.customerImpact), s.newRisks.trim() ? `New risks or vulnerabilities: ${t(s.newRisks)}` : ""].filter(Boolean).join("\n\n");
  return {
    certificationPackageOverviewUri: cpoUri,
    ...(t(s.assessor) ? { assessorName: t(s.assessor) } : {}),
    ...(t(s.relatedVulnerability) ? { relatedVulnerability: t(s.relatedVulnerability) } : {}),
    changeType: s.type,
    changeTypeExplanation: t(s.explanation),
    changeDescription: desc,
    ...(t(s.reason) ? { reason: t(s.reason) } : {}),
    ...(impact ? { customerImpact: impact } : {}),
    planAndTimeline: { summary: t(s.plan) || "No plan summary recorded.", ...(s.plannedStart ? { plannedStart: s.plannedStart } : {}), ...(s.plannedCompletion ? { plannedCompletion: s.plannedCompletion } : {}) },
    ...(c.affected.length ? { impactedControls: c.affected } : {}),
    ...(t(c.analysis) ? { impactAnalysis: t(c.analysis) } : {}),
  };
}
