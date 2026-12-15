import "server-only";
import { all, get, run } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { createProblem, respondProblem, reviewProblem, tally, isOpen, overdue, type Request } from "./evidence-core";
export * from "./evidence-core";

export type EvidenceRequest = {
  id: number; system_id: number; assessment_id: number | null; assessment: string | null; control_id: string | null; control_label: string | null;
  title: string; detail: string; assignee_id: number | null; assignee: string | null; requested_by: number | null; requester: string | null;
  due_date: string | null; status: string; response: string; responded_by: number | null; responder: string | null; responded_at: string | null;
  reviewed_by: number | null; reviewer: string | null; reviewed_at: string | null; review_note: string; created_at: string;
  profile_assessment_id?: number | null; profile_req_ref?: string | null; profile_assessment?: string | null;
};
const SELECT = `SELECT e.*, a.name AS assessment, pa.name AS profile_assessment, c.label AS control_label, au.display_name AS assignee, ru.display_name AS requester, pu.display_name AS responder, vu.display_name AS reviewer
  FROM evidence_requests e LEFT JOIN assessments a ON a.id = e.assessment_id LEFT JOIN profile_assessments pa ON pa.id = e.profile_assessment_id LEFT JOIN controls c ON c.id = e.control_id
  LEFT JOIN users au ON au.id = e.assignee_id LEFT JOIN users ru ON ru.id = e.requested_by LEFT JOIN users pu ON pu.id = e.responded_by LEFT JOIN users vu ON vu.id = e.reviewed_by`;
const ORDER = "ORDER BY CASE e.status WHEN 'Returned' THEN 0 WHEN 'Open' THEN 1 WHEN 'Submitted' THEN 2 ELSE 3 END, e.due_date IS NULL, e.due_date, e.id DESC";

export const requestsFor = (systemId: number, f: { assessment?: number | undefined; control?: string } = {}) =>
  all<EvidenceRequest>(`${SELECT} WHERE e.system_id = ?${f.assessment ? " AND e.assessment_id = ?" : ""}${f.control ? " AND e.control_id = ?" : ""} ${ORDER}`, systemId, ...(f.assessment ? [f.assessment] : []), ...(f.control ? [f.control] : []));
export const requestById = (systemId: number, id: number) => get<EvidenceRequest>(`${SELECT} WHERE e.system_id = ? AND e.id = ?`, systemId, id) ?? null;
export const requestFiles = (id: number) => all<{ id: number; title: string; filename: string; sha256: string; uploaded_at: string }>("SELECT id, title, filename, sha256, uploaded_at FROM artifacts WHERE evidence_request_id = ? ORDER BY id", id);

const today = () => new Date().toISOString().slice(0, 10);
const load = (systemId: number, id: number) => { const r = requestById(systemId, id); if (!r) throw new Error("Evidence request not found."); return r; };

export function createRequest(u: User, systemId: number, x: { title: string; detail: string; assessment_id: number | null; control_id: string | null; assignee_id: number; due_date: string | null; profile?: { assessment_id: number; req_ref: string } | null }) {
  if (!hasRole(u, systemId, ["SCA", "ISSM"])) throw new Error("Only an SCA or the ISSM can request evidence.");
  if (x.assessment_id && !get("SELECT 1 AS x FROM assessments WHERE id = ? AND system_id = ?", x.assessment_id, systemId)) throw new Error("Assessment not found.");
  if (x.control_id && !get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = ?", systemId, x.control_id)) throw new Error("That control is not selected for this system.");
  if (x.profile && !get("SELECT 1 AS x FROM profile_results r JOIN profile_assessments a ON a.id = r.assessment_id WHERE a.id = ? AND a.system_id = ? AND r.req_ref = ?", x.profile.assessment_id, systemId, x.profile.req_ref)) throw new Error("That requirement is not in a framework assessment of this system.");
  const assignee = get<{ id: number; is_admin: number; active: number; username: string; display_name: string; email: string | null }>("SELECT * FROM users WHERE id = ?", x.assignee_id);
  const p = createProblem({ title: x.title, due_date: x.due_date, today: today(), assigneeHasRole: !!assignee && !!assignee.active && hasRole(assignee as unknown as User, systemId, [...EDITOR_ROLES]) });
  if (p) throw new Error(p);
  const id = Number(run("INSERT INTO evidence_requests(system_id, assessment_id, control_id, title, detail, assignee_id, requested_by, due_date, profile_assessment_id, profile_req_ref) VALUES (?,?,?,?,?,?,?,?,?,?)",
    systemId, x.assessment_id, x.control_id, x.title.trim().slice(0, 300), x.detail.slice(0, 4000), x.assignee_id, u.id, x.due_date, x.profile?.assessment_id ?? null, x.profile?.req_ref ?? null).lastInsertRowid);
  audit(u, "Requested evidence", { system: systemId, entity: "evidence_request", id, details: { title: x.title, control: x.control_id, profile_requirement: x.profile ? `${x.profile.assessment_id}:${x.profile.req_ref}` : undefined, assignee: assignee!.username, due: x.due_date } });
  return id;
}

/** Record the system team's response. Files are stored by the caller first, then linked here. */
/**
 * Check that this user may respond to the request now, before anything is stored: the caller runs this ahead of saving
 * uploaded files, so someone without a system role can't attach files to a request and then be refused.
 */
export function respondCheck(u: User, systemId: number, r: Request, x: { response: string; files: number }) {
  if (!hasRole(u, systemId, [...EDITOR_ROLES])) throw new Error("You need a system role (SO, ISSM, ISSO, CCP or PO) to respond.");
  const p = respondProblem(r, x);
  if (p) throw new Error(p);
}

export function respondRequest(u: User, systemId: number, id: number, response: string, files: number) {
  const r = load(systemId, id);
  const linked = get<{ n: number }>("SELECT COUNT(*) AS n FROM artifacts WHERE evidence_request_id = ?", id)!.n;
  respondCheck(u, systemId, r, { response, files: files || linked });
  run("UPDATE evidence_requests SET status = 'Submitted', response = ?, responded_by = ?, responded_at = datetime('now') WHERE id = ?", response.trim().slice(0, 8000), u.id, id);
  audit(u, "Submitted evidence", { system: systemId, entity: "evidence_request", id, details: { files: files || undefined } });
}

export function reviewRequest(u: User, systemId: number, id: number, accept: boolean, note: string) {
  const r = load(systemId, id);
  const p = reviewProblem(r, u.id, hasRole(u, systemId, ["SCA"]), accept, note);
  if (p) throw new Error(p);
  run("UPDATE evidence_requests SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'), review_note = ? WHERE id = ?", accept ? "Accepted" : "Returned", u.id, note.trim().slice(0, 2000), id);
  audit(u, accept ? "Accepted evidence" : "Returned evidence", { system: systemId, entity: "evidence_request", id, details: { note: note.trim() || undefined } });
}

export function cancelRequest(u: User, systemId: number, id: number) {
  const r = load(systemId, id);
  if (!hasRole(u, systemId, ["SCA", "ISSM"])) throw new Error("Only an SCA or the ISSM can cancel a request.");
  if (!isOpen(r.status) && r.status !== "Submitted") throw new Error("This request is already closed.");
  run("UPDATE evidence_requests SET status = 'Cancelled', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?", u.id, id);
  audit(u, "Cancelled evidence request", { system: systemId, entity: "evidence_request", id });
}

/** Requests waiting on this user: assigned to them and open, or submitted for an assessor to review. */
export function evidenceWaitingOn(u: User) {
  const rows = all<EvidenceRequest & { system_name: string }>(`${SELECT.replace("SELECT e.*", "SELECT e.*, s.name AS system_name")} JOIN systems s ON s.id = e.system_id WHERE s.disposed_at IS NULL AND e.status IN ('Open','Returned','Submitted') ${ORDER}`);
  return {
    toAnswer: rows.filter((r) => isOpen(r.status) && r.assignee_id === u.id),
    toReview: rows.filter((r) => r.status === "Submitted" && r.responded_by !== u.id && hasRole(u, r.system_id, ["SCA"])),
  };
}

export function evidencePicture(systemId: number) {
  const rows = all<{ status: string; due_date: string | null; requested_by: number | null; assignee_id: number | null; responded_by: number | null }>("SELECT status, due_date, requested_by, assignee_id, responded_by FROM evidence_requests WHERE system_id = ?", systemId);
  return tally(rows, today());
}
export { overdue };

/** Evidence requests raised for a framework assessment's requirements, by requirement. */
export function requestsForProfileAssessment(systemId: number, assessmentId: number) {
  const by = new Map<string, EvidenceRequest[]>();
  for (const r of all<EvidenceRequest>(`${SELECT} WHERE e.system_id = ? AND e.profile_assessment_id = ? ${ORDER}`, systemId, assessmentId)) (by.get(r.profile_req_ref ?? "") ?? by.set(r.profile_req_ref ?? "", []).get(r.profile_req_ref ?? "")!).push(r);
  return by;
}
