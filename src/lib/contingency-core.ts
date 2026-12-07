// Contingency planning (CP-2, CP-4, CP-6, CP-7, CP-9, CP-10; NIST SP 800-34): business impact analysis, plan gaps and
// test results. Pure.

export const TEST_KINDS = ["Tabletop exercise", "Functional exercise", "Full-scale exercise", "Backup restoration test", "Actual activation"] as const;
export const RESULTS = ["Met", "Partially met", "Not met"] as const;
export type Result = (typeof RESULTS)[number];

export type Func = { id: number; name: string; priority: number; mtd_hours: number | null; rto_hours: number | null; rpo_hours: number | null };
export type Profile = { alt_storage: string; alt_processing: string; backup_frequency: string; backup_location: string; plan_artifact_id: number | null; plan_approved_on: string | null };

/** SP 800-34: the RTO must not exceed the MTD (the system must be back before the mission can no longer tolerate its loss). */
export function functionProblem(f: { name: string; mtd_hours: number | null; rto_hours: number | null; rpo_hours: number | null }) {
  if (!f.name.trim()) return "Name the mission or business function.";
  for (const [k, v] of [["MTD", f.mtd_hours], ["RTO", f.rto_hours], ["RPO", f.rpo_hours]] as const)
    if (v != null && !(Number.isFinite(v) && v >= 0 && v <= 8760)) return `${k} must be between 0 and 8760 hours.`;
  if (f.rto_hours != null && f.mtd_hours != null && f.rto_hours > f.mtd_hours) return "The RTO cannot be longer than the MTD (NIST SP 800-34).";
  return null;
}

export type Outcome = { function_id: number; recovery_hours: number | null; data_loss_hours: number | null; met: boolean | null; why: string };

/** Compare one function's measured recovery against its objectives. null means not exercised or no objective to compare. */
export function functionOutcome(f: Func, recovery: number | null, dataLoss: number | null): Outcome {
  const why: string[] = [];
  let met: boolean | null = null;
  if (recovery != null && f.rto_hours != null) { met = recovery <= f.rto_hours; if (!met) why.push(`recovered in ${recovery} h against an RTO of ${f.rto_hours} h`); }
  if (dataLoss != null && f.rpo_hours != null) { const ok = dataLoss <= f.rpo_hours; met = (met ?? true) && ok; if (!ok) why.push(`lost ${dataLoss} h of data against an RPO of ${f.rpo_hours} h`); }
  return { function_id: f.id, recovery_hours: recovery, data_loss_hours: dataLoss, met, why: why.join("; ") };
}

/** Overall result: Met when every measured objective was met, Not met when none was, Partially met otherwise. */
export function overall(outcomes: Outcome[]): Result | null {
  const measured = outcomes.filter((o) => o.met != null);
  if (!measured.length) return null;
  if (measured.every((o) => o.met)) return "Met";
  if (measured.every((o) => !o.met)) return "Not met";
  return "Partially met";
}

/**
 * Gaps in the plan, given the controls the system has selected (bare IDs, e.g. "cp-6"; only CP-6, CP-7 and CP-9 are asked
 * about, and contingency.ts reads only those). Each gap names the control it
 * affects, so it can be read against the baseline.
 */
export function planGaps(p: Profile | null, funcs: Func[], selected: Set<string>, lastTestOn: string | null, today: string): { control: string; text: string }[] {
  const out: { control: string; text: string }[] = [];
  if (!p?.plan_artifact_id) out.push({ control: "CP-2", text: "No contingency plan document is linked." });
  if (!p?.plan_approved_on) out.push({ control: "CP-2", text: "No plan approval date is recorded." });
  if (!funcs.length) out.push({ control: "CP-2", text: "No mission or business functions are listed (business impact analysis)." });
  for (const f of funcs) {
    if (f.rto_hours == null || f.rpo_hours == null || f.mtd_hours == null) out.push({ control: "CP-2", text: `${f.name}: MTD, RTO and RPO are not all set.` });
    const pr = functionProblem(f);
    if (pr) out.push({ control: "CP-2", text: `${f.name}: ${pr}` });
  }
  if (selected.has("cp-6") && !p?.alt_storage.trim()) out.push({ control: "CP-6", text: "Selected, but no alternate storage site is recorded." });
  if (selected.has("cp-7") && !p?.alt_processing.trim()) out.push({ control: "CP-7", text: "Selected, but no alternate processing site is recorded." });
  if (selected.has("cp-9") && !p?.backup_frequency.trim()) out.push({ control: "CP-9", text: "Selected, but the backup frequency is not recorded." });
  if (!lastTestOn) out.push({ control: "CP-4", text: "The plan has never been tested." });
  else {
    const days = Math.floor((Date.parse(today) - Date.parse(lastTestOn)) / 86_400_000);
    if (days > 365) out.push({ control: "CP-4", text: `The last test was ${days} days ago (more than a year).` });
  }
  return out;
}

/** Recurring review outcome for a test result, so the CP-4 cadence is kept in one place. */
export const reviewOutcomeFor = (r: Result | null) => (r === "Met" || r == null ? "Completed" : "Completed with findings");

/** Parse an hours field: blank is null. */
export function hours(v: string): number | null {
  if (!v.trim()) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 8760) throw new Error(`"${v}" is not a number of hours between 0 and 8760.`);
  return Math.round(n * 100) / 100;
}

/** An objective in hours for print: whole days from 48 hours up, hours below. */
export const hoursText = (h: number | null) => (h == null ? "—" : h >= 48 && h % 24 === 0 ? `${h / 24} days` : `${h} h`);

/** How many measured functions in a test's stored outcomes recovered within their objectives, or "" if none was measured. */
export function recoveredText(outcomesJson: string): string {
  let list: Outcome[];
  try { list = JSON.parse(outcomesJson || "[]"); } catch { return ""; }
  const m = Array.isArray(list) ? list.filter((x) => x && x.met != null) : [];
  if (!m.length) return "";
  return `${m.filter((x) => x.met).length} of ${m.length} function${m.length === 1 ? "" : "s"} recovered within objectives`;
}

// ---- Across systems: when each system is next due a contingency plan test, and its plan gaps. ----

/** CP-4: test at least yearly (planGaps flags a test more than 365 days old); due soon within 60 days of that. */
export const TEST_EVERY_DAYS = 365;
export const DUE_SOON_DAYS = 60;
export type TestState = "Current" | "Due soon" | "Overdue" | "Never tested";
export type CpSummary = {
  state: TestState; last: string | null; due: string | null; lastKind: string | null; lastResult: string | null;
  plan: boolean; approvedOn: string | null; functions: number; gaps: number; gapControls: string[];
};

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * One system's contingency summary. lastTest is the latest test that counts for CP-4 (a backup restoration test alone
 * doesn't), gaps are planGaps' for the same system and day.
 */
export function cpSummary(p: Profile | null, funcs: Func[], lastTest: { test_date: string; kind: string; result: string | null } | null, gaps: { control: string }[], today: string): CpSummary {
  const due = lastTest ? addDays(lastTest.test_date, TEST_EVERY_DAYS) : null;
  const state: TestState = !due ? "Never tested" : due < today ? "Overdue" : due <= addDays(today, DUE_SOON_DAYS) ? "Due soon" : "Current";
  return {
    state, last: lastTest?.test_date ?? null, due, lastKind: lastTest?.kind ?? null, lastResult: lastTest?.result ?? null,
    plan: !!p?.plan_artifact_id, approvedOn: p?.plan_approved_on ?? null, functions: funcs.length,
    gaps: gaps.length, gapControls: [...new Set(gaps.map((g) => g.control))].sort(),
  };
}

export const CP_FILTERS = [["attention", "Need attention"], ["overdue", "Overdue or never tested"], ["soon", "Due soon"], ["notmet", "Last test not met"], ["noplan", "No plan linked"], ["all", "All systems"]] as const;
export type CpFilter = (typeof CP_FILTERS)[number][0];
export const cpFilterOf = (v: string | null | undefined): CpFilter => (CP_FILTERS.some(([k]) => k === v) ? v as CpFilter : "attention");

const fellShort = (s: CpSummary) => s.lastResult === "Partially met" || s.lastResult === "Not met";

/** Whether a system's summary shows under a filter. Need attention: a test not current, any plan gap, or the last test fell short. */
export function cpMatches(s: CpSummary, f: CpFilter): boolean {
  if (f === "all") return true;
  if (f === "overdue") return s.state === "Overdue" || s.state === "Never tested";
  if (f === "soon") return s.state === "Due soon";
  if (f === "notmet") return fellShort(s);
  if (f === "noplan") return !s.plan;
  return s.state !== "Current" || s.gaps > 0 || fellShort(s);
}

const CP_STATE_ORDER: Record<TestState, number> = { Overdue: 0, "Never tested": 1, "Due soon": 2, Current: 3 };
/** Overdue, never tested, due soon, then current; within each, a last test that fell short first, then the most plan gaps. */
export function cpOrder(a: CpSummary, b: CpSummary) {
  return CP_STATE_ORDER[a.state] - CP_STATE_ORDER[b.state] || Number(fellShort(b)) - Number(fellShort(a)) || b.gaps - a.gaps;
}

export const CP_CSV_HEAD = ["Next test", "Due", "Last test", "Last test kind", "Last result", "Plan linked", "Plan approved", "Functions", "Plan gaps", "Gap controls"];
export const cpCsvRow = (s: CpSummary) => [s.state, s.due ?? "", s.last ?? "", s.lastKind ?? "", s.lastResult ?? "", s.plan ? "Yes" : "No", s.approvedOn ?? "", String(s.functions), String(s.gaps), s.gapControls.join(" ")];
