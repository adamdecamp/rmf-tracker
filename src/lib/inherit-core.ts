// Inherited (common) controls checked against the provider's own record: a control is only as good as the provider's
// implementation of it (PM-10, CA-7). Pure: dates are ISO days compared as UTC.
import type { Reminder } from "./reminder-core.ts";

export type InheritState = "Withdrawn" | "Not implemented" | "Other Than Satisfied" | "Assessment overdue";
export const INHERIT_STATES: InheritState[] = ["Withdrawn", "Not implemented", "Other Than Satisfied", "Assessment overdue"];
const PENDING = ["Planned", "Partially Implemented", "Not Implemented"];

/** The provider's side of one inherited control; p_* are null when the provider has no such control. */
export type ProviderSide = { p_included: number | null; p_offered: number | null; p_impl: string | null; p_assess: string | null; p_last_assessed: string | null; p_freq: number | null };

/** What is wrong with the provider's control, or null when it is offered, implemented and assessed on schedule. */
export function inheritState(r: ProviderSide, today: string): InheritState | null {
  if (!r.p_included || !r.p_offered) return "Withdrawn";
  if (PENDING.includes(r.p_impl ?? "")) return "Not implemented";
  if (r.p_assess === "Other Than Satisfied") return "Other Than Satisfied";
  if (r.p_last_assessed && r.p_freq) {
    const due = new Date(Date.parse(r.p_last_assessed.slice(0, 10) + "T00:00:00Z") + r.p_freq * 86_400_000).toISOString().slice(0, 10);
    if (due < today) return "Assessment overdue";
  }
  return null;
}

export const inheritText: Record<InheritState, string> = {
  Withdrawn: "no longer offered by the provider",
  "Not implemented": "not yet implemented by the provider",
  "Other Than Satisfied": "assessed Other Than Satisfied at the provider",
  "Assessment overdue": "overdue for reassessment at the provider",
};

export type InheritRow = ProviderSide & { label: string; provider: string };
export type InheritProblem = { label: string; provider: string; state: InheritState };
/** A system's inherited controls and those with a problem at the provider, worst first. */
export function inheritSummary(rows: InheritRow[], today: string) {
  const problems: InheritProblem[] = [];
  for (const r of rows) { const st = inheritState(r, today); if (st) problems.push({ label: r.label, provider: r.provider, state: st }); }
  problems.sort((a, b) => INHERIT_STATES.indexOf(a.state) - INHERIT_STATES.indexOf(b.state));
  const by = Object.fromEntries(INHERIT_STATES.map((s) => [s, problems.filter((p) => p.state === s).length])) as Record<InheritState, number>;
  return { inherited: rows.length, problems, by };
}

/** One sentence per state with problems: "2 inherited controls are not yet implemented by the provider (AC-2, AU-6)". */
export function inheritLines(problems: InheritProblem[], n = 5): string[] {
  return INHERIT_STATES.flatMap((s) => {
    const xs = problems.filter((p) => p.state === s);
    if (!xs.length) return [];
    const names = xs.slice(0, n).map((p) => `${p.label} from ${p.provider}`).join(", ") + (xs.length > n ? `, and ${xs.length - n} more` : "");
    return [`${xs.length} inherited control${xs.length === 1 ? " is" : "s are"} ${inheritText[s]} (${names})`];
  });
}

/** One digest reminder per system for its ISSM and ISSO when inherited controls have a problem at the provider. */
export function inheritReminder(s: { id: number; name: string }, problems: InheritProblem[]): Reminder | null {
  if (!problems.length) return null;
  return {
    system_id: s.id, system: s.name, kind: "Review", urgency: "Overdue", due: null, path: `/systems/${s.id}/controls?inherit=problem`, roles: ["ISSM", "ISSO"],
    title: `${inheritLines(problems, 4).join("; ")}. Work it out with the provider, implement the control yourself, or record the risk.`,
  };
}
