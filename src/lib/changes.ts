import "server-only";
import { all, get, run, tx } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { withRev } from "./rev";
import { setTask } from "./systems";
import { sodSettings } from "./sod";
import { analysisProblem, decisionProblem, implementProblem, emergencyOverdue, deciderRoles, affectedControls, needsAo, type Change } from "./change-core";
export * from "./change-core";

export type ChangeRow = Change & {
  id: number; system_id: number; title: string; description: string; affected_controls: string; created_at: string; updated_at: string;
  analyzed_at: string | null; decided_by: number | null; decision_note: string; implemented_by: number | null; verified_at: string | null; verified_by: number | null;
  requester: string | null; analyst: string | null; decider: string | null; implementer: string | null; verifier: string | null;
};
const SELECT = `SELECT c.*, r.display_name AS requester, a.display_name AS analyst, d.display_name AS decider, i.display_name AS implementer, v.display_name AS verifier
  FROM change_requests c LEFT JOIN users r ON r.id = c.requested_by LEFT JOIN users a ON a.id = c.analyzed_by LEFT JOIN users d ON d.id = c.decided_by
  LEFT JOIN users i ON i.id = c.implemented_by LEFT JOIN users v ON v.id = c.verified_by`;
export const changesFor = (systemId: number) => all<ChangeRow>(`${SELECT} WHERE c.system_id = ? ORDER BY c.status IN ('Verified','Rejected'), c.id DESC`, systemId);
export const changeById = (systemId: number, id: number) => get<ChangeRow>(`${SELECT} WHERE c.system_id = ? AND c.id = ?`, systemId, id) ?? null;

const must = (u: User, systemId: number, roles: readonly string[], what: string) => { if (!hasRole(u, systemId, roles as never)) throw new Error(`You need one of these roles on this system to ${what}: ${roles.join(", ")}.`); };
const load = (systemId: number, id: number) => { const c = changeById(systemId, id); if (!c) throw new Error("Change not found."); return c; };

export function createChange(u: User, systemId: number, x: { title: string; description: string; emergency: boolean }) {
  must(u, systemId, EDITOR_ROLES, "request a change");
  if (!x.title.trim()) throw new Error("Give the change a title.");
  const id = Number(run("INSERT INTO change_requests(system_id, title, description, emergency, status, requested_by) VALUES (?,?,?,?, 'Proposed', ?)", systemId, x.title.trim().slice(0, 300), x.description.slice(0, 8000), x.emergency ? 1 : 0, u.id).lastInsertRowid);
  setTask(systemId, "M-1", "In Progress", u.id);
  audit(u, "Requested change", { system: systemId, entity: "change", id, details: { title: x.title, emergency: x.emergency || undefined } });
  return id;
}

/** Security impact analysis (CM-4). Can be revised until the change is decided. */
export function analyzeChange(u: User, systemId: number, id: number, a: { security_impact: string; analysis: string; affected_controls: string; reauth_required: boolean }) {
  must(u, systemId, [...EDITOR_ROLES, "SCA"], "analyze a change");
  const c = load(systemId, id);
  if (!["Proposed", "Analyzed"].includes(c.status) && !(c.emergency && c.status === "Implemented" && !c.decided_at)) throw new Error("The analysis can only change before the change is decided.");
  const p = analysisProblem(a);
  if (p) throw new Error(p);
  run("UPDATE change_requests SET security_impact = ?, analysis = ?, affected_controls = ?, reauth_required = ?, analyzed_by = ?, analyzed_at = datetime('now'), status = CASE WHEN status = 'Proposed' THEN 'Analyzed' ELSE status END, updated_at = datetime('now') WHERE id = ?",
    a.security_impact, a.analysis.slice(0, 8000), a.affected_controls.slice(0, 1000), a.reauth_required ? 1 : 0, u.id, id);
  audit(u, "Analyzed change (CM-4)", { system: systemId, entity: "change", id, details: { impact: a.security_impact, controls: affectedControls(a.affected_controls), reauth: a.reauth_required || undefined } });
}

/** Change board (or AO) decision (CM-3). */
export function decideChange(u: User, systemId: number, id: number, approve: boolean, note: string) {
  const c = load(systemId, id);
  const p = decisionProblem(c, u.id, hasRole(u, systemId, [...deciderRoles(c)]), sodSettings().reviews);
  if (p) throw new Error(p);
  if (!approve && !note.trim()) throw new Error("Give the reason for rejecting the change.");
  const backOut = !approve && c.status === "Implemented";
  run("UPDATE change_requests SET status = ?, decided_by = ?, decided_at = datetime('now'), decision_note = ?, updated_at = datetime('now') WHERE id = ?",
    approve ? (c.status === "Implemented" ? "Implemented" : "Approved") : "Rejected", u.id, note.trim().slice(0, 2000), id);
  audit(u, approve ? "Approved change" : "Rejected change", { system: systemId, entity: "change", id, details: { by: needsAo(c) ? "AO" : "change board", note: note.trim() || undefined, emergency_after_the_fact: c.status === "Implemented" || undefined, back_out_required: backOut || undefined } });
  return { backOut };
}

/** Mark implemented; the controls named in the analysis are queued for reassessment (CA-7, CM-4(2)). */
export function implementChange(u: User, systemId: number, rev: string, id: number) {
  must(u, systemId, EDITOR_ROLES, "record a change as implemented");
  const c = load(systemId, id);
  const p = implementProblem(c);
  if (p) throw new Error(p);
  const ids = affectedControls(c.affected_controls);
  const queued = tx(() => {
    run("UPDATE change_requests SET status = 'Implemented', implemented_by = ?, implemented_at = datetime('now'), updated_at = datetime('now') WHERE id = ?", u.id, id);
    let n = 0;
    for (const b of ids) n += Number(run("UPDATE system_controls SET reassess_change_id = ? WHERE system_id = ? AND control_id = ? AND included = 1", id, systemId, withRev(rev, b)).changes);
    return n;
  });
  audit(u, "Implemented change", { system: systemId, entity: "change", id, details: { emergency: c.emergency || undefined, approved: !!c.decided_at, reassessment_queued: queued } });
  return queued;
}

/** Verify the change after implementation: it was made as approved and the affected controls still work (CM-4(2)). */
export function verifyChange(u: User, systemId: number, id: number, note: string) {
  must(u, systemId, ["ISSM", "ISSO", "SCA"], "verify a change");
  const c = load(systemId, id);
  if (c.status !== "Implemented") throw new Error("Only an implemented change can be verified.");
  if (c.emergency && !c.decided_at) throw new Error("This emergency change still needs approval after the fact.");
  run("UPDATE change_requests SET status = 'Verified', verified_by = ?, verified_at = datetime('now'), decision_note = CASE WHEN ? <> '' THEN decision_note || CASE WHEN decision_note <> '' THEN '\n' ELSE '' END || 'Verification: ' || ? ELSE decision_note END, updated_at = datetime('now') WHERE id = ?", u.id, note.trim(), note.trim(), id);
  audit(u, "Verified change", { system: systemId, entity: "change", id, details: { note: note.trim() || undefined } });
}

/** Changes waiting on this user's decision. */
export function changesWaitingOn(u: User) {
  const sod = sodSettings().reviews;
  return all<ChangeRow & { system_name: string }>(`${SELECT.replace("SELECT c.*", "SELECT c.*, s.name AS system_name")} JOIN systems s ON s.id = c.system_id WHERE s.disposed_at IS NULL AND (c.status = 'Analyzed' OR (c.status = 'Implemented' AND c.emergency = 1 AND c.decided_at IS NULL)) ORDER BY c.updated_at`)
    .filter((c) => !decisionProblem(c, u.id, hasRole(u, c.system_id, [...deciderRoles(c)]), sod));
}

export function changePicture(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const list = changesFor(systemId);
  const lastAuth = get<{ d: string | null }>("SELECT MAX(created_at) AS d FROM authorizations WHERE system_id = ?", systemId)?.d ?? "";
  return {
    awaitingDecision: list.filter((c) => c.status === "Analyzed").length,
    emergencyOverdue: list.filter((c) => emergencyOverdue(c, today)).length,
    reauthPending: list.filter((c) => c.reauth_required && ["Approved", "Implemented", "Verified"].includes(c.status) && (c.decided_at ?? c.updated_at) > lastAuth).length,
    reassessQueued: get<{ n: number }>("SELECT COUNT(*) AS n FROM system_controls WHERE system_id = ? AND reassess_change_id IS NOT NULL", systemId)!.n,
  };
}
