// Where each assessment stands against its plan (CA-2): still open past its end date, planned but not started by its
// start date, or completed with controls in its scope left without a result. Pure.
import type { Reminder } from "./reminder-core.ts";

export type ProgressState = "Past end date" | "Not started" | "Completed with gaps";
/** One assessment: its plan, how many controls are in scope, and how many of them have a whole-control result. */
export type AssessRow = { id: number; name: string; status: string; start_date: string | null; end_date: string | null; scope: number; results: number };

export function progressState(a: AssessRow, today: string): ProgressState | null {
  if (a.status === "Complete") return a.results < a.scope ? "Completed with gaps" : null;
  if (a.end_date && a.end_date.slice(0, 10) < today) return "Past end date";
  if (a.status === "Planned" && a.start_date && a.start_date.slice(0, 10) < today) return "Not started";
  return null;
}

/** Share of the scope with a result, as a whole percent (0 for an empty scope). */
export const progressPct = (a: AssessRow) => (a.scope ? Math.round((Math.min(a.results, a.scope) / a.scope) * 100) : 0);

export type ProgressItem = { id: number; name: string; state: ProgressState; left: number; end_date: string | null };
export function progressSummary(rows: AssessRow[], today: string): ProgressItem[] {
  return rows.flatMap((a) => { const s = progressState(a, today); return s ? [{ id: a.id, name: a.name, state: s, left: Math.max(0, a.scope - a.results), end_date: a.end_date }] : []; });
}

const TEXT: Record<ProgressState, (x: ProgressItem) => string> = {
  "Past end date": (x) => `"${x.name}" is still open after its end date (${x.end_date?.slice(0, 10)}), with ${x.left} control${x.left === 1 ? "" : "s"} in scope not yet assessed`,
  "Not started": (x) => `"${x.name}" was planned to start by now and is still marked Planned`,
  "Completed with gaps": (x) => `"${x.name}" is marked complete with ${x.left} control${x.left === 1 ? "" : "s"} in its scope left without a result`,
};
export const progressLines = (xs: ProgressItem[]) => xs.map((x) => TEXT[x.state](x));

/** A digest reminder for the assessor's side (SCA) and the ISSM when an assessment is late or closed with gaps. */
export function progressReminder(sys: { id: number; name: string }, xs: ProgressItem[]): Reminder | null {
  if (!xs.length) return null;
  const late = xs.some((x) => x.state === "Past end date");
  return {
    system_id: sys.id, system: sys.name, kind: "Assessment", urgency: late ? "Overdue" : "Waiting", due: xs.find((x) => x.state === "Past end date")?.end_date?.slice(0, 10) ?? null,
    path: xs.length === 1 && xs[0] ? `/systems/${sys.id}/assess/${xs[0].id}` : `/systems/${sys.id}/assess`, roles: ["SCA", "ISSM"],
    title: `${progressLines(xs).join("; ")}. Finish it, move its dates and record why, or reopen it for the missing results (CA-2).`,
  };
}
