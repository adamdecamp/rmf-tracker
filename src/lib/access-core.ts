// Access requests (DD Form 2875 / SAAR style, AC-2): a user asks for a role on a system, acknowledges the rules of
// behavior (PL-4), their supervisor approves, then an official on the system approves and the role is granted. Pure.

export const ROLES = ["AO", "AODR", "SO", "ISSM", "ISSO", "SCA", "CCP", "PO", "VIEW"] as const;
/** Roles that decide or attest (authorization, ownership, security management, independent assessment) need the AO. */
export const PRIVILEGED = ["AO", "AODR", "SO", "ISSM", "SCA"] as const;
export const STATUSES = ["Pending supervisor", "Pending approval", "Approved", "Denied", "Withdrawn"] as const;
export type Status = (typeof STATUSES)[number];
export const isPending = (s: string) => s === "Pending supervisor" || s === "Pending approval";

export const approverRoles = (role: string): string[] => ((PRIVILEGED as readonly string[]).includes(role) ? ["AO"] : ["ISSM", "SO"]);

export type Req = { requester_id: number; supervisor_id: number | null; supervisor_decided_by: number | null; role: string; status: string };

export function createProblem(x: { requesterId: number; supervisorId: number | null; supervisorActive: boolean; role: string; justification: string; alreadyHasRole: boolean; duplicatePending: boolean; robAcknowledged: boolean; systemOpen: boolean }) {
  if (!x.systemOpen) return "That system is not accepting requests.";
  if (!(ROLES as readonly string[]).includes(x.role)) return "Choose a role.";
  if (x.alreadyHasRole) return "You already hold that role on this system.";
  if (x.duplicatePending) return "You already have a pending request for that role on this system.";
  if (x.justification.trim().length < 20) return "Explain why you need this access (at least 20 characters).";
  if (!x.supervisorId || !x.supervisorActive) return "Name your supervisor; they approve the request first.";
  if (x.supervisorId === x.requesterId) return "Your supervisor can't be you.";
  if (!x.robAcknowledged) return "Read and acknowledge the rules of behavior.";
  return null;
}

/** The named supervisor (or an administrator standing in) approves or denies first; never the requester. */
export function supervisorProblem(r: Req, userId: number, isAdmin: boolean, approve: boolean, note: string) {
  if (r.status !== "Pending supervisor") return "This request is not waiting for a supervisor.";
  if (userId === r.requester_id) return "You can't approve your own request.";
  if (userId !== r.supervisor_id && !isAdmin) return "Only the named supervisor can decide this step.";
  if (!approve && !note.trim()) return "Say why the request is denied.";
  return null;
}

/**
 * The system's approver: the AO for privileged roles, otherwise the ISSM or SO; an administrator may stand in.
 * The approver must be a different person from the requester and from whoever approved as supervisor (AC-5).
 */
export function approverProblem(r: Req, userId: number, userRoles: string[], isAdmin: boolean, approve: boolean, note: string) {
  if (r.status !== "Pending approval") return "This request is not waiting for approval.";
  if (userId === r.requester_id) return "You can't approve your own request.";
  if (userId === r.supervisor_decided_by) return "You approved this request as supervisor; another official must give the second approval.";
  const need = approverRoles(r.role);
  if (!isAdmin && !need.some((x) => userRoles.includes(x))) return `This request needs approval from the system's ${need.join(" or ")}.`;
  if (!approve && !note.trim()) return "Say why the request is denied.";
  return null;
}

/** A user's acknowledgement is current when it matches the rules of behavior now in force. */
export const robCurrent = (ackVersion: string | null, version: string) => !!ackVersion && ackVersion === version;

export const DEFAULT_ROB = `Rules of behavior for the RMF Tracker

1. I will use this system only for official risk management work I am authorized to do.
2. I will protect the security information in it (system weaknesses, POA&M items, scan results) and share it only with people who need it for their duties.
3. I will not share my account or credentials, and I will lock or sign out of my session when I step away.
4. I will report suspected incidents, misuse or unauthorized disclosure to my ISSM or ISSO right away.
5. I understand my activity is logged and audited, and that misuse may lead to loss of access and disciplinary or legal action.`;

/** Role combinations on one system that undermine separation of duties (AC-5) or assessor independence (CA-2(1)). */
const CONFLICTS: Record<string, string[]> = {
  SCA: ["SO", "ISSM", "ISSO", "CCP"], SO: ["SCA", "AO", "AODR"], ISSM: ["SCA", "AO", "AODR"], ISSO: ["SCA", "AO", "AODR"], CCP: ["SCA"],
  AO: ["SO", "ISSM", "ISSO"], AODR: ["SO", "ISSM", "ISSO"],
};
export function roleConflicts(role: string, held: string[]) {
  const bad = (CONFLICTS[role] ?? []).filter((r) => held.includes(r));
  if (!bad.length) return null;
  const why = role === "SCA" || bad.includes("SCA") ? "assessor independence, CA-2(1)" : "separation of duties, AC-5";
  return `Also holds ${bad.join(", ")} on this system; ${role} with ${bad.join(" or ")} weakens ${why}.`;
}

export type NoticeKind = "to-supervisor" | "to-approver" | "decided";
/** Subject and body of the e-mail notice for each step of a request. */
export function accessNotice(kind: NoticeKind, a: { requester: string; role: string; system_name: string; justification: string; status?: string; note?: string; approverRoles?: string[] }) {
  const what = `${a.role} on ${a.system_name}`;
  if (kind === "to-supervisor") return { subject: `Access request from ${a.requester} needs your approval`, body: `${a.requester} named you as their supervisor on a request for ${what}.\n\nJustification: ${a.justification}\n\nApprove or deny it under Approvals.` };
  if (kind === "to-approver") return { subject: `Access request for ${what} needs your approval`, body: `${a.requester}'s supervisor approved a request for ${what}. It needs the system's ${(a.approverRoles ?? []).join(" or ")}.\n\nJustification: ${a.justification}\n\nApprove or deny it under Approvals.` };
  const ok = a.status === "Approved";
  return { subject: `Your access request for ${what} was ${ok ? "approved" : "denied"}`, body: ok ? `Your request for ${what} was approved, and the role is now active.` : `Your request for ${what} was denied.${a.note ? `\n\nReason: ${a.note}` : ""}` };
}
