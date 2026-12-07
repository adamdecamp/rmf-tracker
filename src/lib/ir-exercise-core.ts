// Incident response tests and exercises (IR-3): what was exercised, how, who took part, whether the capability proved
// effective, and the gaps found. Pure.

/** IR-3 discussion: checklists, walk-throughs, tabletop exercises, simulations and comprehensive exercises. */
export const EXERCISE_KINDS = ["Tabletop exercise", "Walk-through or checklist", "Simulation", "Functional exercise", "Full-scale exercise"] as const;
export const RESULTS = ["Effective", "Effective with gaps", "Not effective"] as const;
export type Result = (typeof RESULTS)[number];

export type ExerciseInput = {
  exercise_date: string; kind: string; scenario: string; participants: string; result: string;
  coordinated: boolean; findings: string; artifact_id: number | null; makePoam: boolean;
};

/** Why an exercise can't be recorded, or null. Anything short of effective needs its gaps written down. */
export function exerciseProblem(x: ExerciseInput, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.exercise_date) || Number.isNaN(Date.parse(x.exercise_date))) return "Enter the exercise date.";
  if (x.exercise_date > today) return "The exercise date cannot be in the future.";
  if (!(EXERCISE_KINDS as readonly string[]).includes(x.kind)) return "Choose the kind of test or exercise.";
  if (!x.scenario.trim()) return "Describe the scenario that was exercised.";
  if (!(RESULTS as readonly string[]).includes(x.result)) return "Choose the result.";
  if (x.result !== "Effective" && !x.findings.trim()) return "Describe the gaps found: the result was not fully effective.";
  if (x.makePoam && x.result === "Effective") return "An effective result has no gaps to put on the POA&M.";
  return null;
}

/** The outcome recorded on the IR-3 recurring review. */
export const reviewOutcome = (r: string) => (r === "Effective" ? "Completed" : "Completed with findings");

/** The POA&M severity for the gaps: Not effective is High, otherwise Moderate. */
export const gapSeverity = (r: string) => (r === "Not effective" ? "High" : "Moderate");

export const resultTone = (r: string) => (r === "Effective" ? "ok" : r === "Effective with gaps" ? "warn" : "bad");
