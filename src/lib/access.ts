import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import { audit, systemRoles, type User } from "./auth";
import { createProblem, supervisorProblem, approverProblem, approverRoles, robCurrent, isPending, accessNotice, DEFAULT_ROB } from "./access-core";
import { notifyUsers } from "./notify";
export * from "./access-core";

/** The rules of behavior in force and their version (a short hash of the text, so any edit makes a new version). */
export function rob() {
  const text = getSetting("rob_text") || DEFAULT_ROB;
  return { text, version: crypto.createHash("sha256").update(text).digest("hex").slice(0, 12), changed: getSetting("rob_changed_at") || null, custom: !!getSetting("rob_text") };
}

export function saveRob(u: User, text: string, gate: boolean) {
  if (!u.is_admin) throw new Error("Only an administrator can change the rules of behavior.");
  // Check the text before changing anything: a refused save must not turn the sign-in gate on or off by itself.
  const t = text.trim();
  if (t.length < 50) throw new Error("The rules of behavior need at least 50 characters.");
  if (t.length > 20000) throw new Error("The rules of behavior are limited to 20,000 characters.");
  const gateChanged = robGateOn() !== gate;
  if (gateChanged) { setSetting("rob_gate", gate ? "1" : "0"); audit(u, gate ? "Required rules of behavior at sign-in" : "Stopped requiring rules of behavior at sign-in"); }
  const before = rob().version;
  setSetting("rob_text", t === DEFAULT_ROB ? "" : t);
  const after = rob().version;
  if (after === before) return gateChanged;
  setSetting("rob_changed_at", new Date().toISOString().slice(0, 19).replace("T", " "));
  audit(u, "Changed rules of behavior", { details: { version: after, previous: before } });
  return true;
}

export function robStatus(userId: number) {
  const r = rob();
  const me = get<{ rob_version: string | null; rob_ack_at: string | null }>("SELECT rob_version, rob_ack_at FROM users WHERE id = ?", userId);
  return { ...r, ackVersion: me?.rob_version ?? null, ackAt: me?.rob_ack_at ?? null, current: robCurrent(me?.rob_version ?? null, r.version) };
}

export function acknowledgeRob(u: User, version: string) {
  const r = rob();
  if (version !== r.version) throw new Error("The rules of behavior changed while you were reading them; read the current version and acknowledge again.");
  run("UPDATE users SET rob_version = ?, rob_ack_at = datetime('now') WHERE id = ?", r.version, u.id);
  audit(u, "Acknowledged rules of behavior", { entity: "user", id: u.id, details: { version: r.version } });
}

export type AccessRequest = {
  id: number; user_id: number; requester: string; requester_username: string; system_id: number; system_name: string; role: string; justification: string;
  supervisor_id: number | null; supervisor: string | null; status: string; rob_version: string; created_at: string;
  supervisor_decided_by: number | null; supervisor_decider: string | null; supervisor_decided_at: string | null; supervisor_note: string;
  approver_id: number | null; approver: string | null; approved_at: string | null; approver_note: string;
};
const SELECT = `SELECT a.*, a.user_id, ru.display_name AS requester, ru.username AS requester_username, s.name AS system_name, su.display_name AS supervisor,
  sd.display_name AS supervisor_decider, ap.display_name AS approver
  FROM access_requests a JOIN users ru ON ru.id = a.user_id JOIN systems s ON s.id = a.system_id
  LEFT JOIN users su ON su.id = a.supervisor_id LEFT JOIN users sd ON sd.id = a.supervisor_decided_by LEFT JOIN users ap ON ap.id = a.approver_id`;
const asReq = (a: AccessRequest) => ({ requester_id: a.user_id, supervisor_id: a.supervisor_id, supervisor_decided_by: a.supervisor_decided_by, role: a.role, status: a.status });

export const requestableSystems = () => all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name");
export const myRequests = (u: User) => all<AccessRequest>(`${SELECT} WHERE a.user_id = ? ORDER BY a.id DESC`, u.id);
export const systemRequests = (systemId: number) => all<AccessRequest>(`${SELECT} WHERE a.system_id = ? AND a.status IN ('Pending supervisor','Pending approval') ORDER BY a.id`, systemId);
export const accessRequest = (id: number) => get<AccessRequest>(`${SELECT} WHERE a.id = ?`, id) ?? null;

export function createAccessRequest(u: User, x: { system_id: number; role: string; justification: string; supervisor_id: number | null; rob_version: string; rob_ack: boolean }) {
  const sys = get<{ id: number; disposed_at: string | null }>("SELECT id, disposed_at FROM systems WHERE id = ?", x.system_id);
  const sup = x.supervisor_id ? get<{ active: number }>("SELECT active FROM users WHERE id = ?", x.supervisor_id) : null;
  const r = rob();
  const p = createProblem({
    requesterId: u.id, supervisorId: x.supervisor_id, supervisorActive: !!sup?.active, role: x.role, justification: x.justification,
    alreadyHasRole: !!sys && systemRoles(u.id, sys.id).includes(x.role as never),
    duplicatePending: !!get("SELECT 1 AS x FROM access_requests WHERE user_id = ? AND system_id = ? AND role = ? AND status IN ('Pending supervisor','Pending approval')", u.id, x.system_id, x.role),
    robAcknowledged: x.rob_ack && x.rob_version === r.version, systemOpen: !!sys && !sys.disposed_at,
  });
  if (p) throw new Error(p);
  const id = tx(() => {
    run("UPDATE users SET rob_version = ?, rob_ack_at = datetime('now') WHERE id = ?", r.version, u.id);
    return Number(run("INSERT INTO access_requests(user_id, system_id, role, justification, supervisor_id, rob_version) VALUES (?,?,?,?,?,?)", u.id, x.system_id, x.role, x.justification.trim().slice(0, 4000), x.supervisor_id, r.version).lastInsertRowid);
  });
  audit(u, "Requested system access", { system: x.system_id, entity: "access_request", id, details: { role: x.role, supervisor: x.supervisor_id, rules_of_behavior: r.version } });
  const a = accessRequest(id)!;
  const m = accessNotice("to-supervisor", a);
  notifyUsers([x.supervisor_id!], m.subject, m.body, "/approvals");
  return id;
}

export function decideAccessRequest(u: User, id: number, approve: boolean, note: string) {
  const a = accessRequest(id);
  if (!a) throw new Error("Request not found.");
  // A request outlives what it was made for when the account is disabled (PS-4) or the system decommissioned: approving
  // it would hand a role to a separated person, or on a retired system. It can still be denied, which closes it.
  if (approve && isPending(a.status)) {
    if (!get("SELECT 1 AS x FROM users WHERE id = ? AND active = 1", a.user_id)) throw new Error(`${a.requester}'s account is disabled; deny the request instead.`);
    if (get("SELECT 1 AS x FROM systems WHERE id = ? AND disposed_at IS NOT NULL", a.system_id)) throw new Error(`${a.system_name} has been decommissioned; deny the request instead.`);
  }
  if (a.status === "Pending supervisor") {
    const p = supervisorProblem(asReq(a), u.id, !!u.is_admin, approve, note);
    if (p) throw new Error(p);
    run("UPDATE access_requests SET status = ?, supervisor_decided_by = ?, supervisor_decided_at = datetime('now'), supervisor_note = ? WHERE id = ?", approve ? "Pending approval" : "Denied", u.id, note.trim().slice(0, 2000), id);
    audit(u, approve ? "Supervisor approved access request" : "Supervisor denied access request", { system: a.system_id, entity: "access_request", id, details: { requester: a.requester_username, role: a.role, note: note.trim() || undefined, as_admin: u.id !== a.supervisor_id || undefined } });
    const after = accessRequest(id)!;
    if (approve) { const m = accessNotice("to-approver", { ...after, approverRoles: approverRoles(a.role) }); notifyUsers(approversFor(after), m.subject, m.body, "/approvals"); }
    else { const m = accessNotice("decided", { ...after, note }); notifyUsers([a.user_id], m.subject, m.body, "/access"); }
    return approve ? "Approved; it now goes to the system's approver." : "Request denied.";
  }
  const p = approverProblem(asReq(a), u.id, systemRoles(u.id, a.system_id), !!u.is_admin, approve, note);
  if (p) throw new Error(p);
  tx(() => {
    run("UPDATE access_requests SET status = ?, approver_id = ?, approved_at = datetime('now'), approver_note = ? WHERE id = ?", approve ? "Approved" : "Denied", u.id, note.trim().slice(0, 2000), id);
    if (approve) run("INSERT INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?, 'request') ON CONFLICT DO NOTHING", a.system_id, a.user_id, a.role);
  });
  audit(u, approve ? "Approved access request; role granted" : "Denied access request", { system: a.system_id, entity: "access_request", id, details: { requester: a.requester_username, role: a.role, note: note.trim() || undefined } });
  const m = accessNotice("decided", { ...a, status: approve ? "Approved" : "Denied", note });
  notifyUsers([a.user_id], m.subject, m.body, "/access");
  return approve ? `${a.requester} now holds ${a.role} on ${a.system_name}.` : "Request denied.";
}

export function withdrawAccessRequest(u: User, id: number) {
  const a = accessRequest(id);
  if (!a || a.user_id !== u.id) throw new Error("Request not found.");
  if (!isPending(a.status)) throw new Error("Only a pending request can be withdrawn.");
  run("UPDATE access_requests SET status = 'Withdrawn' WHERE id = ?", id);
  audit(u, "Withdrew access request", { system: a.system_id, entity: "access_request", id, details: { role: a.role } });
}

/** Who gives the second approval: active holders of the needed role on the system, or administrators when there are none (a disabled holder can't act). */
function approversFor(a: AccessRequest) {
  const need = approverRoles(a.role);
  const holders = all<{ user_id: number }>(`SELECT DISTINCT e.user_id FROM effective_roles e JOIN users u ON u.id = e.user_id WHERE u.active = 1 AND e.system_id = ? AND e.role IN (${need.map(() => "?").join(",")})`, a.system_id, ...need)
    .map((h) => h.user_id).filter((id) => id !== a.user_id && id !== a.supervisor_decided_by);
  return holders.length ? holders : all<{ id: number }>("SELECT id FROM users WHERE is_admin = 1 AND active = 1").map((x) => x.id).filter((id) => id !== a.user_id && id !== a.supervisor_decided_by);
}

/** When on, everyone must acknowledge the current rules of behavior before using the app. */
export const robGateOn = () => getSetting("rob_gate") === "1";

/**
 * Requests waiting on this user. Supervisors see requests naming them. Approvers see requests needing a role they hold;
 * administrators also see those that nobody on the system can approve, so a request never gets stuck.
 */
export function accessWaitingOn(u: User) {
  const pending = all<AccessRequest>(`${SELECT} WHERE a.status IN ('Pending supervisor','Pending approval') ORDER BY a.id`);
  // A supervisor whose account has since been disabled can't act; administrators may decide that step instead.
  const supervisorGone = (a: AccessRequest) => !get("SELECT 1 AS x FROM users WHERE id = ? AND active = 1", a.supervisor_id);
  const asSupervisor = pending.filter((a) => a.status === "Pending supervisor" && a.user_id !== u.id && (a.supervisor_id === u.id || (!!u.is_admin && supervisorGone(a))));
  const asApprover = pending.filter((a) => {
    if (a.status !== "Pending approval" || a.user_id === u.id || a.supervisor_decided_by === u.id) return false;
    const need = approverRoles(a.role);
    if (need.some((r) => systemRoles(u.id, a.system_id).includes(r as never))) return true;
    if (!u.is_admin) return false;
    const holders = all<{ user_id: number }>(`SELECT DISTINCT e.user_id FROM effective_roles e JOIN users u ON u.id = e.user_id WHERE u.active = 1 AND e.system_id = ? AND e.role IN (${need.map(() => "?").join(",")})`, a.system_id, ...need)
      .filter((h) => h.user_id !== a.user_id && h.user_id !== a.supervisor_decided_by);
    return !holders.length;
  });
  return { asSupervisor, asApprover };
}
