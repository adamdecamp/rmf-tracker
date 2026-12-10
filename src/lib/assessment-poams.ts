import "server-only";
import { all, get, run, tx } from "./db";
import { audit, assertRole, type User } from "./auth";
import { setTask } from "./systems";
import { remediationTimelines } from "./remediation";
import { poamDays } from "./remediation-core";

/**
 * POA&M items for an assessment's Other Than Satisfied results (CA-5), one per control and objective. An item already
 * made for that control and objective is not made again, even if the finding's wording changed since.
 */
export function generatePoamsFromAssessment(u: User, assessmentId: number) {
  const a = get<{ id: number; system_id: number }>("SELECT id, system_id FROM assessments WHERE id = ?", assessmentId);
  if (!a) throw new Error("Assessment not found.");
  assertRole(u, a.system_id, ["SCA", "ISSM", "ISSO", "SO"], "generate POA&M items");
  const findings = all<{ control_id: string; objective_id: string; finding: string; severity: string | null }>("SELECT * FROM assessment_results WHERE assessment_id = ? AND result = 'Other Than Satisfied'", a.id);
  let made = 0;
  const timelines = remediationTimelines();
  tx(() => {
    for (const f of findings) {
      // The weakness starts with the control and objective, which are unique within an assessment.
      const prefix = `${f.control_id.toUpperCase()}${f.objective_id ? " " + f.objective_id : ""}: `;
      const weak = `${prefix}${f.finding.split("\n")[0].slice(0, 180)}`;
      if (get("SELECT 1 AS x FROM poam_items WHERE system_id = ? AND assessment_id = ? AND substr(weakness, 1, ?) = ?", a.system_id, a.id, prefix.length, prefix)) continue;
      run("INSERT INTO poam_items(system_id, control_id, assessment_id, weakness, description, source, severity, scheduled_completion) VALUES (?,?,?,?,?,?,?, date('now', ?))",
        a.system_id, f.control_id, a.id, weak, f.finding, "Security Control Assessment", f.severity ?? "Moderate", `+${poamDays(timelines, f.severity)} days`);
      made++;
    }
  });
  setTask(a.system_id, "A-6", "In Progress", u.id);
  audit(u, "Generated POA&M items from assessment", { system: a.system_id, entity: "assessment", id: a.id, details: { created: made } });
  return { made, findings: findings.length };
}
