// Remediation timelines (RA-5 d, SI-2): how many days a weakness of each severity has, for the scheduled completion of
// POA&M items generated from an assessment and the due date of security tool findings. The organization sets them; the
// defaults are the ones RAMP used before they could be set (FedRAMP's and DHS's 30, 90 and 180 days for high, moderate and
// low). Pure.

export const POAM_SEVERITIES = ["Very High", "High", "Moderate", "Low", "Very Low"] as const;
export const FINDING_SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export type PoamSeverity = (typeof POAM_SEVERITIES)[number];
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
export type Timelines = { poam: Record<PoamSeverity, number>; findings: Record<FindingSeverity, number> };

export const DEFAULT_TIMELINES: Timelines = {
  poam: { "Very High": 30, High: 30, Moderate: 90, Low: 180, "Very Low": 180 },
  findings: { critical: 30, high: 30, medium: 90, low: 180, info: 365 },
};
export const MAX_DAYS = 3650;

const days = (v: unknown, fallback: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_DAYS ? (v as number) : fallback);

/** The stored setting, with the default for anything missing or out of range (a hand-edited or older value never breaks due dates). */
export function readTimelines(json: string | null | undefined): Timelines {
  let o: { poam?: Record<string, unknown>; findings?: Record<string, unknown> } = {};
  try { o = json ? JSON.parse(json) : {}; } catch { o = {}; }
  return {
    poam: Object.fromEntries(POAM_SEVERITIES.map((s) => [s, days(o.poam?.[s], DEFAULT_TIMELINES.poam[s])])) as Timelines["poam"],
    findings: Object.fromEntries(FINDING_SEVERITIES.map((s) => [s, days(o.findings?.[s], DEFAULT_TIMELINES.findings[s])])) as Timelines["findings"],
  };
}

/** Timelines from a form's fields ("poam:High", "findings:critical"), refusing anything that isn't a whole number of days from 1 to 3650. */
export function timelinesFromForm(get: (name: string) => string | null): Timelines {
  const one = (name: string, label: string) => {
    const raw = (get(name) ?? "").trim(), n = Number(raw);
    if (!/^\d+$/.test(raw) || n < 1 || n > MAX_DAYS) throw new Error(`${label}: enter a whole number of days from 1 to ${MAX_DAYS}.`);
    return n;
  };
  return {
    poam: Object.fromEntries(POAM_SEVERITIES.map((s) => [s, one(`poam:${s}`, `POA&M ${s}`)])) as Timelines["poam"],
    findings: Object.fromEntries(FINDING_SEVERITIES.map((s) => [s, one(`findings:${s}`, `Finding ${s}`)])) as Timelines["findings"],
  };
}

/** What changed, for the audit log ("POA&M High: 30 -> 15 days"). */
export function timelineChanges(a: Timelines, b: Timelines): string[] {
  return [
    ...POAM_SEVERITIES.filter((s) => a.poam[s] !== b.poam[s]).map((s) => `POA&M ${s}: ${a.poam[s]} -> ${b.poam[s]} days`),
    ...FINDING_SEVERITIES.filter((s) => a.findings[s] !== b.findings[s]).map((s) => `Finding ${s}: ${a.findings[s]} -> ${b.findings[s]} days`),
  ];
}

/** The lines of an agency's RA-5 or SI-2 values that set remediation times, as the agency words them. */
export const remediationLines = (text: string | undefined) => (text ?? "").split("\n").filter((l) => /^(RA-5 \(d\)|SI-2 \(c\))/.test(l.trim()));

/** Days for a POA&M item of a severity; an unknown or missing severity is treated as Moderate, as generated items are. */
export const poamDays = (t: Timelines, severity: string | null | undefined) =>
  t.poam[(POAM_SEVERITIES as readonly string[]).includes(severity ?? "") ? severity as PoamSeverity : "Moderate"];

/** Days by scan or STIG category: CAT I as High, CAT II as Moderate, CAT III as Low (how their POA&M items are rated). */
export const catDays = (t: Timelines): { high: number; medium: number; low: number } => ({ high: t.poam.High, medium: t.poam.Moderate, low: t.poam.Low });
