import "server-only";
import { all, get, run, tx } from "./db";
import { systemRows, perSystem } from "./org-batch";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { withRev } from "./rev";
import { setTask } from "./systems";
import { sodSettings } from "./sod";
import { analysisProblem, decisionProblem, implementProblem, emergencyOverdue, deciderRoles, affectedControls, needsAo, type Change } from "./change-core";
export * from "./change-core";
import { parseScn, scnProblem, scnSchedule, buildScn, type Scn, type ScnNotice } from "./fedramp-scn-core";
import { controlAcronym } from "./emass-core";
import { registration } from "./registration";

export type ChangeRow = Change & {
  id: number; system_id: number; title: string; description: string; affected_controls: string; created_at: string; updated_at: string;
  analyzed_at: string | null; decided_by: number | null; decision_note: string; implemented_by: number | null; verified_at: string | null; verified_by: number | null;
  scn: string; requester: string | null; analyst: string | null; decider: string | null; implementer: string | null; verifier: string | null;
};
const SELECT = `SELECT c.*, r.display_name AS requester, a.display_name AS analyst, d.display_name AS decider, i.display_name AS implementer, v.display_name AS verifier
  FROM change_requests c LEFT JOIN users r ON r.id = c.requested_by LEFT JOIN users a ON a.id = c.analyzed_by LEFT JOIN users d ON d.id = c.decided_by
  LEFT JOIN users i ON i.id = c.implemented_by LEFT JOIN users v ON v.id = c.verified_by`;
export const changesFor = (systemId: number) => systemRows<ChangeRow>("changesFor", systemId, "c.system_id", (where, by) => `${SELECT} WHERE ${where} ORDER BY ${by}c.status IN ('Verified','Rejected'), c.id DESC`);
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
  // An emergency change implemented before its analysis queued nothing for reassessment then: queue what the analysis names now.
  const queued = c.status === "Implemented" ? queueReassessment(systemId, id, affectedControls(a.affected_controls)) : 0;
  audit(u, "Analyzed change (CM-4)", { system: systemId, entity: "change", id, details: { impact: a.security_impact, controls: affectedControls(a.affected_controls), reauth: a.reauth_required || undefined, ...(queued ? { reassessment_queued: queued } : {}) } });
}

/** Mark the system's included controls among `ids` (bare IDs) for reassessment after this change; returns how many. */
function queueReassessment(systemId: number, changeId: number, ids: string[]) {
  const rev = get<{ control_rev: string }>("SELECT control_rev FROM systems WHERE id = ?", systemId)?.control_rev ?? "rev5";
  let n = 0;
  for (const b of ids) n += Number(run("UPDATE system_controls SET reassess_change_id = ? WHERE system_id = ? AND control_id = ? AND included = 1", changeId, systemId, withRev(rev, b)).changes);
  return n;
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
    reassessQueued: perSystem("reassessQueued", systemId, () => get<{ n: number }>("SELECT COUNT(*) AS n FROM system_controls WHERE system_id = ? AND reassess_change_id IS NOT NULL", systemId)!.n,
      () => new Map(all<{ system_id: number; n: number }>("SELECT system_id, COUNT(*) AS n FROM system_controls WHERE reassess_change_id IS NOT NULL GROUP BY system_id").map((r) => [r.system_id, r.n])), 0),
  };
}

/**
 * Record the FedRAMP significant change evaluation (SCN-CSO-EVA) and notification details for a change. The dates notices
 * were sent stay as recorded; markScnSent changes them.
 */
export function saveScn(u: User, systemId: number, id: number, s: Omit<Scn, "sent"> & { sent?: Scn["sent"] }) {
  must(u, systemId, [...EDITOR_ROLES], "record the significant change evaluation");
  const prior = parseScn(load(systemId, id).scn);
  const t = (v: string, n = 4000) => (v ?? "").trim().slice(0, n);
  const x: Scn = { type: s.type, explanation: t(s.explanation), reason: t(s.reason), customerImpact: t(s.customerImpact), relatedVulnerability: t(s.relatedVulnerability, 300), assessor: t(s.assessor, 200),
    plan: t(s.plan), plannedStart: s.plannedStart || null, plannedCompletion: s.plannedCompletion || null, newRisks: t(s.newRisks), approver: t(s.approver, 300), sent: prior.sent };
  const p = scnProblem(x);
  if (p) throw new Error(p);
  run("UPDATE change_requests SET scn = ?, updated_at = datetime('now') WHERE id = ?", JSON.stringify(x), id);
  audit(u, "Recorded significant change evaluation (FedRAMP SCN)", { system: systemId, entity: "change", id, details: { type: x.type || undefined } });
}

/** Record (or clear, with no date) when a notice was sent. */
export function markScnSent(u: User, systemId: number, id: number, key: ScnNotice, date: string | null) {
  must(u, systemId, [...EDITOR_ROLES], "record a significant change notice");
  const c = load(systemId, id);
  const s = parseScn(c.scn);
  if (!["initial", "final", "finished", "verified", "docs"].includes(key)) throw new Error("Unknown notice.");
  if (date) s.sent[key] = date; else delete s.sent[key];
  const p = scnProblem(s);
  if (p) throw new Error(p);
  run("UPDATE change_requests SET scn = ?, updated_at = datetime('now') WHERE id = ?", JSON.stringify(s), id);
  audit(u, date ? "Recorded a significant change notice as sent" : "Cleared a significant change notice date", { system: systemId, entity: "change", id, details: { notice: key, date: date ?? undefined } });
}

/** A change's significant change notification: the evaluation, its notices and deadlines, and the JSON (null unless adaptive or transformative). */
export function scnFor(systemId: number, id: number, today = new Date().toISOString().slice(0, 10)) {
  const c = changeById(systemId, id);
  if (!c) return null;
  const s = parseScn(c.scn);
  const json = buildScn(s, { title: c.title, description: c.description, analysis: c.analysis, affected: affectedControls(c.affected_controls).map(controlAcronym) }, registration(systemId).fr_cpo_uri);
  return { c, s, json, schedule: scnSchedule(s, { implemented_at: c.implemented_at, verified_at: c.verified_at, emergency: !!c.emergency }, today) };
}

/** Notices due or overdue across a system's changes, soonest first. */
export function scnOutstanding(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  return changesFor(systemId).flatMap((c) => scnSchedule(parseScn(c.scn), { implemented_at: c.implemented_at, verified_at: c.verified_at, emergency: !!c.emergency }, today)
    .filter((n) => n.state === "Due" || n.state === "Overdue" || n.state === "Retroactive").map((n) => ({ change: c, n })))
    .sort((a, b) => (a.n.due ?? "9999").localeCompare(b.n.due ?? "9999"));
}
