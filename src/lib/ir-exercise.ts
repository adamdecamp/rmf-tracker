import "server-only";
import { all, get, run, tx } from "./db";
import { audit, hasRole, type User } from "./auth";
import { withRev } from "./rev";
import { remediationTimelines } from "./remediation";
import { timelineDue } from "./remediation-core";
import { exerciseProblem, reviewOutcome, gapSeverity, type ExerciseInput } from "./ir-exercise-core";
import { INCIDENT_ROLES } from "./incidents";
export * from "./ir-exercise-core";

export type Exercise = {
  id: number; system_id: number; exercise_date: string; kind: string; scenario: string; participants: string; result: string;
  coordinated: number; findings: string; artifact_id: number | null; artifact_title: string | null; review_event_id: number | null;
  poam_id: number | null; recorded_by_name: string | null; recorded_at: string;
};

export const exercisesFor = (systemId: number) =>
  all<Exercise>("SELECT x.*, a.title AS artifact_title, u.username AS recorded_by_name FROM ir_exercises x LEFT JOIN artifacts a ON a.id = x.artifact_id LEFT JOIN users u ON u.id = x.recorded_by WHERE x.system_id = ? ORDER BY x.exercise_date DESC, x.id DESC", systemId);

/**
 * Record an incident response test or exercise. It counts on the system's IR-3 recurring review when there is one, and its gaps
 * can go on the POA&M against IR-3, due by the remediation timeline.
 */
export function recordExercise(u: User, systemId: number, x: ExerciseInput) {
  if (!hasRole(u, systemId, [...INCIDENT_ROLES])) throw new Error("You need a system role (SO, ISSM, ISSO, CCP, PO or SCA) to record an incident response exercise.");
  const today = new Date().toISOString().slice(0, 10);
  const p = exerciseProblem(x, today);
  if (p) throw new Error(p);
  const artifact = x.artifact_id && get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", x.artifact_id, systemId) ? x.artifact_id : null;
  const rev = get<{ control_rev: string }>("SELECT control_rev FROM systems WHERE id = ?", systemId)?.control_rev ?? "rev5";
  const ir3 = withRev(rev, "ir-3");
  const review = get<{ id: number; last_done: string | null }>("SELECT id, last_done FROM recurring_reviews WHERE system_id = ? AND active = 1 AND control_id IN (?, ?) ORDER BY id LIMIT 1", systemId, "ir-3", ir3); // templates store the bare id
  const scenario = x.scenario.trim().slice(0, 2000), findings = x.findings.trim().slice(0, 8000);
  const res = tx(() => {
    let poam: number | null = null;
    if (x.makePoam) {
      const severity = gapSeverity(x.result);
      poam = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?,?,?)",
        systemId, get("SELECT 1 AS x FROM controls WHERE id = ?", ir3) ? ir3 : null, `Incident response exercise ${x.exercise_date}: ${x.result.toLowerCase()}`.slice(0, 300),
        `${x.kind}: ${scenario}\n${findings}`, "Incident Response Exercise", severity, "Open", timelineDue(today, severity, remediationTimelines())).lastInsertRowid);
    }
    let ev: number | null = null;
    if (review) {
      ev = Number(run("INSERT INTO review_events(review_id, done_on, outcome, summary, artifact_id, poam_id, recorded_by) VALUES (?,?,?,?,?,?,?)",
        review.id, x.exercise_date, reviewOutcome(x.result), `${x.kind}: ${scenario} Result: ${x.result}.${findings ? ` ${findings}` : ""}`.slice(0, 4000), artifact, poam, u.id).lastInsertRowid);
      if (!review.last_done || x.exercise_date > review.last_done) run("UPDATE recurring_reviews SET last_done = ? WHERE id = ?", x.exercise_date, review.id);
    }
    const id = Number(run("INSERT INTO ir_exercises(system_id, exercise_date, kind, scenario, participants, result, coordinated, findings, artifact_id, review_event_id, poam_id, recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      systemId, x.exercise_date, x.kind, scenario, x.participants.trim().slice(0, 1000), x.result, x.coordinated ? 1 : 0, findings, artifact, ev, poam, u.id).lastInsertRowid);
    return { id, poam, counted: !!review };
  });
  audit(u, "Recorded incident response exercise", { system: systemId, entity: "ir_exercise", id: res.id, details: { kind: x.kind, result: x.result, poam: res.poam ?? undefined } });
  return res;
}
