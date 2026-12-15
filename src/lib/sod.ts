import "server-only";
import { all, get, getSetting, run, tx } from "./db";
import { audit, hasRole, type User } from "./auth";
import { assertPoamEditable } from "./poam-owner";
import { closureScope, closureNeedsValidation, editClosureNeedsValidation, downgradeNeedsIssm, closureDecisionProblem, reviewActionProblem, VALIDATOR_ROLES, type ClosureScope } from "./sod-core";
export * from "./sod-core";

export function sodSettings(): { reviews: boolean; closureScope: ClosureScope } {
  return { reviews: getSetting("sod_reviews") !== "0", closureScope: closureScope(getSetting("sod_poam_closure")) };
}

/** Why separation of duties stops this user acting on the current stage of this review, or null when it doesn't. */
export function reviewProblem(userId: number, workflowId: number): string | null {
  const w = get<{ submitted_by: number | null }>("SELECT submitted_by FROM workflows WHERE id = ?", workflowId);
  const approvedBy = all<{ user_id: number }>("SELECT user_id FROM workflow_events WHERE workflow_id = ? AND action = 'Approved' AND user_id IS NOT NULL", workflowId).map((r) => r.user_id);
  return reviewActionProblem({ enforced: sodSettings().reviews, userId, submittedBy: w?.submitted_by ?? null, approvedBy });
}

/** Throws if separation of duties stops this user acting on the current stage of this review. */
export function assertReviewSeparation(u: User, workflowId: number) {
  const p = reviewProblem(u.id, workflowId);
  if (p) throw new Error(p);
}

export const needsValidation = (severity: string | null | undefined) => closureNeedsValidation(severity, sodSettings().closureScope);
export const downgradeNeedsApproval = (beforeSeverity: string | null | undefined, severity: string) => downgradeNeedsIssm(beforeSeverity, severity, sodSettings().closureScope);
export const editNeedsValidation = (o: Parameters<typeof editClosureNeedsValidation>[0]) => editClosureNeedsValidation(o, sodSettings().closureScope);

export type Closure = { id: number; poam_id: number; system_id: number; to_status: string; justification: string; requested_by: number; requester: string; requested_at: string; status: string; decided_by: number | null; decider: string | null; decided_at: string | null; decision_note: string };
const SELECT = `SELECT c.*, ru.username AS requester, du.username AS decider FROM poam_closures c LEFT JOIN users ru ON ru.id = c.requested_by LEFT JOIN users du ON du.id = c.decided_by`;

export const pendingClosure = (poamId: number) => get<Closure>(`${SELECT} WHERE c.poam_id = ? AND c.status = 'Pending'`, poamId) ?? null;
export const closureHistory = (poamId: number) => all<Closure>(`${SELECT} WHERE c.poam_id = ? ORDER BY c.id DESC`, poamId);
export const pendingClosuresForSystem = (systemId: number) => all<Closure>(`${SELECT} WHERE c.system_id = ? AND c.status = 'Pending'`, systemId).map((c) => c.poam_id);

/** Ask for a closure to be validated. One pending request per item; the item's status does not change until approved. */
export function requestClosure(u: User, poam: { id: number; system_id: number; severity: string }, toStatus: string, justification: string) {
  if (!justification.trim()) throw new Error(`Closing a ${poam.severity} item needs validation by the ISSM or SCA: give a closure justification (what was fixed and the evidence).`);
  // The item must be on the system the request is recorded for: that system's validators decide it.
  if (!get("SELECT 1 AS x FROM poam_items WHERE id = ? AND system_id = ?", poam.id, poam.system_id)) throw new Error("POA&M item not found.");
  if (pendingClosure(poam.id)) throw new Error("A closure request for this item is already waiting for validation.");
  assertPoamEditable(poam.id);
  const id = Number(run("INSERT INTO poam_closures(poam_id, system_id, to_status, justification, requested_by) VALUES (?,?,?,?,?)", poam.id, poam.system_id, toStatus, justification.trim().slice(0, 4000), u.id).lastInsertRowid);
  audit(u, "Requested POA&M closure", { system: poam.system_id, entity: "poam", id: poam.id, details: { request: id, to_status: toStatus, severity: poam.severity } });
  return id;
}

export function decideClosure(u: User, requestId: number, decision: "approve" | "reject", note: string) {
  const c = get<Closure>(`${SELECT} WHERE c.id = ?`, requestId);
  if (!c || c.status !== "Pending") throw new Error("This closure request is no longer pending.");
  const p = closureDecisionProblem({ userId: u.id, requestedBy: c.requested_by, hasValidatorRole: hasRole(u, c.system_id, [...VALIDATOR_ROLES]) });
  if (p) throw new Error(p);
  if (decision === "reject" && !note.trim()) throw new Error("Say why the closure is rejected, so the requester knows what is missing.");
  if (decision === "approve") assertPoamEditable(c.poam_id);
  const today = new Date().toISOString().slice(0, 10);
  tx(() => {
    run("UPDATE poam_closures SET status = ?, decided_by = ?, decided_at = datetime('now'), decision_note = ? WHERE id = ?", decision === "approve" ? "Approved" : "Rejected", u.id, note.trim().slice(0, 2000), c.id);
    if (decision === "approve")
      run("UPDATE poam_items SET status = ?, completed_at = COALESCE(completed_at, datetime('now')), updated_at = datetime('now'), description = description || ? WHERE id = ? AND system_id = ?",
        c.to_status, `\nClosure validated ${today} by ${u.username} (requested by ${c.requester}).`, c.poam_id, c.system_id);
  });
  audit(u, decision === "approve" ? "Validated POA&M closure" : "Rejected POA&M closure", { system: c.system_id, entity: "poam", id: c.poam_id, details: { request: c.id, requested_by: c.requester, note: note.trim() || undefined } });
}

export function withdrawClosure(u: User, requestId: number) {
  const c = get<Closure>(`${SELECT} WHERE c.id = ?`, requestId);
  if (!c || c.status !== "Pending") throw new Error("This closure request is no longer pending.");
  if (c.requested_by !== u.id && !hasRole(u, c.system_id, ["ISSM"])) throw new Error("Only the requester or the ISSM can withdraw a closure request.");
  run("UPDATE poam_closures SET status = 'Withdrawn', decided_by = ?, decided_at = datetime('now') WHERE id = ?", u.id, c.id);
  audit(u, "Withdrew POA&M closure request", { system: c.system_id, entity: "poam", id: c.poam_id, details: { request: c.id } });
}

/** Closure requests waiting on this user: they hold ISSM or SCA on the system and did not make the request. */
export function closuresWaitingOn(u: User) {
  return all<Closure & { system_name: string; weakness: string; severity: string }>(
    `SELECT c.*, ru.username AS requester, NULL AS decider, s.name AS system_name, p.weakness, p.severity FROM poam_closures c
     JOIN poam_items p ON p.id = c.poam_id JOIN systems s ON s.id = c.system_id LEFT JOIN users ru ON ru.id = c.requested_by
     WHERE c.status = 'Pending' AND c.requested_by <> ? AND s.disposed_at IS NULL ORDER BY c.requested_at`, u.id,
  ).filter((c) => hasRole(u, c.system_id, [...VALIDATOR_ROLES]));
}
