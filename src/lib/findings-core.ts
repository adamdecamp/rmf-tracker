// Assessment findings and the POA&M: every control assessed Other Than Satisfied needs an open POA&M item, or an
// accepted risk, while the weakness stands (CA-5), and a control that was Satisfied and now isn't is a regression to
// look into (CA-7). Pure: rows come from the caller.
import type { Reminder } from "./reminder-core.ts";

/** Statuses of a POA&M item that still track a weakness: being remediated, or the risk accepted. */
export const TRACKING = ["Open", "Ongoing", "Risk Accepted"];

export type Untracked = "No POA&M" | "POA&M closed";
/** One of the system's own controls (not inherited) assessed Other Than Satisfied, with the statuses of its POA&M items. */
export type FindingRow = { control_id: string; label: string; poam: string | null };

/** Why a finding is off the POA&M, or null when an item still tracks it. A closed item means the weakness came back, or
 * the item was closed while the control still fails. */
export function untrackedState(r: FindingRow): Untracked | null {
  const st = (r.poam ?? "").split(",").filter(Boolean);
  if (st.some((s) => TRACKING.includes(s))) return null;
  return st.length ? "POA&M closed" : "No POA&M";
}

/** One whole-control result from an assessment, oldest first within each control. */
export type ResultRow = { control_id: string; label: string; result: string; day: string; assessment: string; assessment_id: number };
export type Regression = { control_id: string; label: string; was: string; now: string; assessment: string };

/** Controls whose latest result is Other Than Satisfied after an earlier assessment found them Satisfied. */
export function regressions(rows: ResultRow[]): Regression[] {
  const by = new Map<string, ResultRow[]>();
  for (const r of rows) { const xs = by.get(r.control_id) ?? []; xs.push(r); by.set(r.control_id, xs); }
  const out: Regression[] = [];
  for (const xs of by.values()) {
    const last = xs[xs.length - 1];
    if (last.result !== "Other Than Satisfied") continue;
    const before = [...xs].reverse().find((x) => x.assessment_id !== last.assessment_id);
    if (before?.result === "Satisfied") out.push({ control_id: last.control_id, label: last.label, was: before.day, now: last.day, assessment: last.assessment });
  }
  return out;
}

export type FindingSummary = { ots: number; untracked: { control_id: string; label: string; state: Untracked }[]; regressed: Regression[] };
export function findingSummary(findings: FindingRow[], results: ResultRow[]): FindingSummary {
  const untracked = findings.flatMap((r) => { const s = untrackedState(r); return s ? [{ control_id: r.control_id, label: r.label, state: s }] : []; });
  return { ots: findings.length, untracked, regressed: regressions(results) };
}

const names = (xs: { label: string }[], n: number) => xs.slice(0, n).map((x) => x.label).join(", ") + (xs.length > n ? `, and ${xs.length - n} more` : "");

/** Sentences for next actions and reminders: one for findings off the POA&M, one for regressions. */
export function findingLines(s: FindingSummary, n = 5): string[] {
  const out: string[] = [];
  const none = s.untracked.filter((x) => x.state === "No POA&M"), closed = s.untracked.filter((x) => x.state === "POA&M closed");
  if (none.length) out.push(`${none.length} control${none.length === 1 ? "" : "s"} assessed Other Than Satisfied ${none.length === 1 ? "has" : "have"} no POA&M item (${names(none, n)})`);
  if (closed.length) out.push(`${closed.length} control${closed.length === 1 ? " is" : "s are"} still Other Than Satisfied with ${closed.length === 1 ? "its" : "their"} POA&M item${closed.length === 1 ? "" : "s"} closed (${names(closed, n)})`);
  if (s.regressed.length) out.push(`${s.regressed.length} control${s.regressed.length === 1 ? "" : "s"} assessed Satisfied before ${s.regressed.length === 1 ? "is" : "are"} now Other Than Satisfied (${names(s.regressed, n)})`);
  return out;
}

/** A digest reminder for the ISSM and ISSO when findings are off the POA&M (regressions alone are left to the pages). */
export function findingReminder(sys: { id: number; name: string }, s: FindingSummary): Reminder | null {
  if (!s.untracked.length) return null;
  const lines = findingLines({ ...s, regressed: [] }, 4);
  return {
    system_id: sys.id, system: sys.name, kind: "Review", urgency: "Overdue", due: null, path: `/systems/${sys.id}/controls?finding=untracked`, roles: ["ISSM", "ISSO"],
    title: `${lines.join("; ")}. Open a POA&M item for each weakness, or have the AO accept the risk (CA-5).`,
  };
}
