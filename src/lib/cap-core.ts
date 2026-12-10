// The CMMC Assessment Process (CAP) for a third-party (C3PAO or DIBCAC) assessment: its four phases, each with the
// milestones the organization tracks (planned date, date done, owner). Pure: cap.ts reads and writes the rows.
import { addDays } from "./frameworks-core.ts";

export type PhaseId = "plan" | "conduct" | "report" | "closeout";
export const PHASES: { id: PhaseId; label: string; about: string }[] = [
  { id: "plan", label: "1. Plan and prepare the assessment", about: "The C3PAO and the organization agree the assessment, its scope and plan, and confirm the organization is ready." },
  { id: "conduct", label: "2. Conduct the assessment", about: "The assessment team examines evidence, interviews and tests, and validates preliminary results with the organization." },
  { id: "report", label: "3. Report the assessment results", about: "The C3PAO briefs its findings and submits the results to CMMC eMASS; the submission date is the CMMC Status Date." },
  { id: "closeout", label: "4. POA&M closeout assessment", about: "With a Conditional status, the requirements on the POA&M are reassessed within 180 days of the status date (32 CFR 170.21(b))." },
];

/** `from`: a milestone whose date the assessment itself records (the status date, the closeout date). */
export type Milestone = { key: string; phase: PhaseId; label: string; from?: "status_date" | "closeout_on" };
export const MILESTONES: Milestone[] = [
  { key: "request", phase: "plan", label: "Assessment requested from the C3PAO" },
  { key: "agreement", phase: "plan", label: "Arrangements agreed (contract, team, dates)" },
  { key: "scope", phase: "plan", label: "CMMC Assessment Scope and system security plan provided" },
  { key: "pre_form", phase: "plan", label: "Pre-assessment form uploaded to CMMC eMASS" },
  { key: "plan", phase: "plan", label: "Assessment plan agreed" },
  { key: "readiness", phase: "plan", label: "Readiness review: decision to proceed" },
  { key: "kickoff", phase: "conduct", label: "Kickoff meeting" },
  { key: "evidence", phase: "conduct", label: "Evidence examined, interviews and tests held" },
  { key: "preliminary", phase: "conduct", label: "Preliminary results validated with the organization" },
  { key: "briefing", phase: "report", label: "Final findings briefing" },
  { key: "submitted", phase: "report", label: "Results submitted to CMMC eMASS (CMMC Status Date)", from: "status_date" },
  { key: "closeout", phase: "closeout", label: "POA&M closeout assessment", from: "closeout_on" },
];
export const milestone = (key: string) => MILESTONES.find((m) => m.key === key);

export type CapRow = { key: string; planned_on: string | null; done_on: string | null; owner: string; note: string };
export type CapAssessment = { status: string; outcome: string | null; status_date: string | null; closeout_on: string | null };
export type MilestoneView = Milestone & { planned_on: string | null; done_on: string | null; owner: string; note: string; state: "Done" | "Overdue" | "Planned" | "Not planned" };
export type PhaseView = { id: PhaseId; label: string; about: string; state: "Done" | "In progress" | "Not started" | "Not needed"; start: string | null; end: string | null; milestones: MilestoneView[] };

/**
 * Each phase with its milestones as they stand. A milestone the assessment records (the status date, the closeout date)
 * takes its date from there; the closeout's planned date defaults to 180 days after the status date. Phase 4 is needed
 * only after a Conditional status.
 */
export function capPicture(rows: CapRow[], a: CapAssessment, today: string): PhaseView[] {
  const by = new Map(rows.map((r) => [r.key, r]));
  const conditional = a.outcome === "Conditional" || !!a.closeout_on;
  return PHASES.map((p) => {
    const ms = MILESTONES.filter((m) => m.phase === p.id).map((m): MilestoneView => {
      const r = by.get(m.key);
      const done = (m.from ? a[m.from] : null) ?? r?.done_on ?? null;
      const planned = r?.planned_on ?? (m.key === "closeout" && a.status_date ? addDays(a.status_date, 180) : null);
      return { ...m, planned_on: planned, done_on: done, owner: r?.owner ?? "", note: r?.note ?? "", state: done ? "Done" : planned && planned < today ? "Overdue" : planned ? "Planned" : "Not planned" };
    });
    const dates = ms.flatMap((m) => [m.done_on ?? m.planned_on]).filter((d): d is string => !!d).sort();
    const state = p.id === "closeout" && !conditional ? "Not needed" : ms.every((m) => m.done_on) ? "Done" : ms.some((m) => m.done_on) ? "In progress" : "Not started";
    return { ...p, state, start: dates[0] ?? null, end: dates.at(-1) ?? null, milestones: ms };
  });
}

/** The phase the assessment is in: the first that isn't done (or not needed). */
export const currentPhase = (phases: PhaseView[]) => phases.find((p) => p.state !== "Done" && p.state !== "Not needed") ?? null;

/** Planned milestones past their date and not done, in a phase still needed. */
export const overdueMilestones = (phases: PhaseView[]) => phases.filter((p) => p.state !== "Not needed").flatMap((p) => p.milestones.filter((m) => m.state === "Overdue"));

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);

/** What is wrong with a milestone as entered, or null. */
export function milestoneProblem(m: Milestone | undefined, x: { planned_on: string | null; done_on: string | null }, today: string): string | null {
  if (!m) return "Unknown milestone.";
  for (const [d, what] of [[x.planned_on, "planned date"], [x.done_on, "date done"]] as const) if (d && !isDay(d)) return `Give the ${what} as a date.`;
  if (x.done_on && x.done_on > today) return "The date done can't be in the future.";
  if (m.from && x.done_on) return `${m.label}: its date is recorded on the assessment itself.`;
  return null;
}
