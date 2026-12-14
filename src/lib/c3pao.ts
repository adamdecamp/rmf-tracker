import "server-only";
// External assessors (a C3PAO's, or DCMA DIBCAC's) on a CMMC assessment. The ISSM or system owner assigns them to one
// assessment; their accounts reach only that assessment, through the assessor pages (/c3pao), and record its results.
import { all, get, run, tx } from "./db";
import { audit, hashPassword, passwordProblem, type User } from "./auth";
import { fwAssessment, activeAssessorIds, type FwAssessment } from "./frameworks";
import { target } from "./frameworks-core";
import { assessorProblem } from "./c3pao-core";
import { moduleOn } from "./modules";

export type AssessorRow = { user_id: number; username: string; display_name: string; email: string | null; external_org: string; active: number; until: string | null; added_at: string; added_by: string | null; removed_at: string | null; last_login_at: string | null };

const today = () => new Date().toISOString().slice(0, 10);

/** Every assessor ever assigned to the assessment, current first. */
export const fwAssessors = (aid: number) => all<AssessorRow>(
  `SELECT f.user_id, u.username, u.display_name, u.email, u.external_org, u.active, f.until, f.added_at, b.display_name AS added_by, f.removed_at, u.last_login_at
   FROM fw_assessors f JOIN users u ON u.id = f.user_id LEFT JOIN users b ON b.id = f.added_by WHERE f.assessment_id = ? ORDER BY f.removed_at IS NOT NULL, f.added_at`, aid);

/** Only CMMC assessments made by a third party take an external assessor. */
export const takesAssessor = (a: Pick<FwAssessment, "target">) => { const w = target(a.target)?.who; return w === "C3PAO" || w === "DIBCAC"; };

export type AssessorInput = { username: string; display_name: string; email: string; external_org: string; password: string; until: string };

/**
 * Assign an external assessor. A new username creates their account (password sign-in, no system or unit role); an
 * existing external account is reused, so one assessor can be on several assessments. A staff account can't be assigned.
 */
export function addAssessor(u: User, a: FwAssessment, x: AssessorInput) {
  if (!takesAssessor(a)) throw new Error("Only a Level 2 (C3PAO) or Level 3 (DIBCAC) assessment takes an external assessor.");
  if (a.status === "Completed" && (a.outcome !== "Conditional" || a.closeout_on)) throw new Error("The assessment is completed. An assessor can be added while it is in progress or during its POA&M closeout.");
  const username = x.username.trim();
  if (!/^[A-Za-z0-9._@-]{3,64}$/.test(username)) throw new Error("Username must be 3–64 letters, digits, dot, dash, underscore or @.");
  const until = x.until.trim() || null;
  const p = assessorProblem({ until, today: today() });
  if (p) throw new Error(p);
  return tx(() => {
    let acct = get<{ id: number; external_org: string | null; is_admin: number }>("SELECT id, external_org, is_admin FROM users WHERE username = ?", username);
    let created = false;
    if (acct) {
      if (!acct.external_org) throw new Error(`${username} is a staff account. Give the assessor an account of their own.`);
    } else {
      const org = x.external_org.trim().slice(0, 200);
      if (!org) throw new Error("Give the assessor's organization (the C3PAO, or DCMA DIBCAC).");
      const pp = passwordProblem(x.password);
      if (pp) throw new Error(pp);
      const id = Number(run("INSERT INTO users(username, display_name, email, password_hash, is_admin, external_org) VALUES (?,?,?,?,0,?)",
        username, x.display_name.trim().slice(0, 200) || username, x.email.trim().slice(0, 200) || null, hashPassword(x.password), org).lastInsertRowid);
      acct = { id, external_org: org, is_admin: 0 };
      created = true;
      audit(u, "Created external assessor account", { system: a.system_id, entity: "user", id: username, details: { organization: org } });
    }
    run(`INSERT INTO fw_assessors(assessment_id, user_id, until, added_by) VALUES (?,?,?,?)
         ON CONFLICT(assessment_id, user_id) DO UPDATE SET until = excluded.until, added_by = excluded.added_by, added_at = datetime('now'), removed_at = NULL, removed_by = NULL`,
      a.id, acct.id, until, u.id);
    audit(u, "Assigned an external assessor", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { username, organization: acct.external_org, until } });
    return { created, username };
  });
}

/** End an assessor's access to the assessment. Their results stay, with their name on each. */
export function removeAssessor(u: User, a: FwAssessment, userId: number) {
  const r = get<{ username: string }>("SELECT u.username FROM fw_assessors f JOIN users u ON u.id = f.user_id WHERE f.assessment_id = ? AND f.user_id = ? AND f.removed_at IS NULL", a.id, userId);
  if (!r) throw new Error("That assessor isn't assigned.");
  run("UPDATE fw_assessors SET removed_at = datetime('now'), removed_by = ? WHERE assessment_id = ? AND user_id = ?", u.id, a.id, userId);
  // Signed out of the assessment now, unless they are still on another one.
  if (!assessorAssessments(userId).length) run("DELETE FROM sessions WHERE user_id = ?", userId);
  audit(u, "Removed an external assessor", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { username: r.username } });
}

export type AssignedRow = { id: number; name: string; target: string; status: string; outcome: string | null; system: string; acronym: string | null; until: string | null };

/** The assessments an external assessor can open now. */
/** An external assessor's current assignments: none while the SP 800-171 and CMMC module is turned off. */
export const assessorAssessments = (userId: number, day = today()) => !moduleOn("frameworks") ? [] : all<AssignedRow>(
  `SELECT a.id, a.name, a.target, a.status, a.outcome, s.name AS system, s.acronym, f.until FROM fw_assessors f JOIN fw_assessments a ON a.id = f.assessment_id JOIN systems s ON s.id = a.system_id
   WHERE f.user_id = ? AND f.removed_at IS NULL AND (f.until IS NULL OR f.until >= ?) ORDER BY a.created_at DESC`, userId, day);

/** The assessment, if this external assessor is assigned to it now. */
export function assignedAssessment(u: User, aid: number): FwAssessment | undefined {
  if (!u.external_org || !Number.isInteger(aid) || !moduleOn("frameworks")) return undefined;
  const a = fwAssessment(aid);
  return a && activeAssessorIds(a.id).includes(u.id) ? a : undefined;
}

/** The artifacts an assessor may download: those linked as evidence to the assessment's results, or kept with it at completion. */
export function evidenceIds(a: FwAssessment & { retained_artifacts?: string }): Set<number> {
  const ids = all<{ id: number }>("SELECT DISTINCT CAST(j.value AS INTEGER) AS id FROM fw_results r, json_each(r.artifact_ids) j WHERE r.assessment_id = ?", a.id).map((r) => r.id);
  const kept = JSON.parse(get<{ retained_artifacts: string | null }>("SELECT retained_artifacts FROM fw_assessments WHERE id = ?", a.id)?.retained_artifacts ?? "[]") as number[];
  return new Set([...ids, ...kept]);
}

export type EvidenceRow = { id: number; title: string; filename: string; sha256: string; category: string; uploaded_at: string; size: number; stored_name: string };
export function evidenceList(a: FwAssessment): EvidenceRow[] {
  const ids = [...evidenceIds(a)];
  if (!ids.length) return [];
  return all<EvidenceRow>(`SELECT id, title, filename, sha256, category, uploaded_at, size, stored_name FROM artifacts WHERE system_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY title`, a.system_id, JSON.stringify(ids));
}
