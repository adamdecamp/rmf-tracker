import "server-only";
import { all, get, run, tx } from "./db";
import { audit, assertRole, visibleSystemIds, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { notifyUsers } from "./notify";
import { effImpl, effAssess, type SysControlRow } from "./systems";
import { evidenceWaitingOn } from "./evidence";
import { ownerProblem, poamState, controlNeed, findingState, FINDING_ATTENTION, ORDER } from "./assign-core";
import { myDirectiveWork } from "./directives";
import { myCertificates } from "./certs";
import { myFacilities } from "./facility";
export * from "./assign-core";

const today = () => new Date().toISOString().slice(0, 10);

/** People who can own work on a system: active users with a role other than read-only. */
export const assignable = (systemId: number) => all<{ id: number; display_name: string; roles: string }>(
  "SELECT u.id, u.display_name, group_concat(DISTINCT r.role) AS roles FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND r.role <> 'VIEW' AND u.active = 1 GROUP BY u.id ORDER BY u.display_name", systemId);

/** Throws unless the person can own work on the system: an active account with a role other than read-only. */
export function checkOwner(systemId: number, ownerId: number) {
  const o = get<{ id: number; active: number }>("SELECT id, active FROM users WHERE id = ?", ownerId);
  const roles = o ? all<{ role: string }>("SELECT DISTINCT role FROM effective_roles WHERE user_id = ? AND system_id = ?", ownerId, systemId).map((r) => r.role) : [];
  const p = ownerProblem({ exists: !!o, active: !!o?.active, roles });
  if (p) throw new Error(p);
}

export function setPoamOwner(u: User, systemId: number, poamId: number, ownerId: number | null) {
  assertRole(u, systemId, [...EDITOR_ROLES, "SCA"], "assign POA&M items");
  const p = get<{ weakness: string; owner_id: number | null }>("SELECT weakness, owner_id FROM poam_items WHERE id = ? AND system_id = ?", poamId, systemId);
  if (!p) throw new Error("POA&M item not found.");
  if (p.owner_id === ownerId) return false;
  if (ownerId) checkOwner(systemId, ownerId);
  run("UPDATE poam_items SET owner_id = ?, updated_at = datetime('now') WHERE id = ?", ownerId, poamId);
  audit(u, ownerId ? "Assigned POA&M item" : "Unassigned POA&M item", { system: systemId, entity: "poam", id: poamId, details: { owner: ownerId } });
  const sys = get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", systemId)!;
  if (ownerId && ownerId !== u.id) notifyUsers([ownerId], `POA&M item #${poamId} on ${sys.acronym || sys.name} was assigned to you`, `${u.display_name} assigned you POA&M item #${poamId} on ${sys.name}: ${p.weakness}`, `/systems/${systemId}/poam/${poamId}`);
  return true;
}

export function setControlOwner(u: User, systemId: number, controlId: string, ownerId: number | null) {
  assertRole(u, systemId, [...EDITOR_ROLES], "assign control owners");
  const c = get<{ owner_id: number | null; label: string }>("SELECT sc.owner_id, c.label FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND sc.control_id = ?", systemId, controlId);
  if (!c) throw new Error("Control is not selected for this system.");
  if (c.owner_id === ownerId) return false;
  if (ownerId) checkOwner(systemId, ownerId);
  run("UPDATE system_controls SET owner_id = ? WHERE system_id = ? AND control_id = ?", ownerId, systemId, controlId);
  audit(u, ownerId ? "Assigned control owner" : "Removed control owner", { system: systemId, entity: "control", id: controlId, details: { owner: ownerId } });
  const sys = get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", systemId)!;
  if (ownerId && ownerId !== u.id) notifyUsers([ownerId], `You now own ${c.label} on ${sys.acronym || sys.name}`, `${u.display_name} made you the owner of control ${c.label} on ${sys.name}.`, `/systems/${systemId}/controls/${controlId}`);
  return true;
}

export const ownerName = (id: number | null) => (id ? get<{ display_name: string }>("SELECT display_name FROM users WHERE id = ?", id)?.display_name ?? null : null);

/** What a person owns that needs attention, on systems they can still see. */
export function myWork(u: User) {
  const ids = visibleSystemIds(u), day = today();
  const vis = (sid: number) => ids === "all" || ids.includes(sid);
  const poams = all<{ id: number; system_id: number; system: string; acronym: string | null; weakness: string; severity: string; status: string; scheduled_completion: string | null; ms_overdue: number }>(
    `SELECT p.id, p.system_id, s.name AS system, s.acronym, p.weakness, p.severity, p.status, p.scheduled_completion, (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id AND m.status <> 'Complete' AND m.due_date IS NOT NULL AND substr(m.due_date, 1, 10) < date('now')) AS ms_overdue FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE p.owner_id = ? AND p.status IN ('Open','Ongoing') AND s.disposed_at IS NULL`, u.id)
    .filter((p) => vis(p.system_id)).map((p) => ({ ...p, state: poamState(p, day) })).sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.scheduled_completion ?? "9999").localeCompare(b.scheduled_completion ?? "9999"));
  const ctrls = all<SysControlRow & { system: string; acronym: string | null }>(
    `SELECT sc.*, c.label, c.title, s.name AS system, s.acronym, ps.impl_status AS inherited_status, ps.assess_status AS inherited_assess FROM system_controls sc JOIN controls c ON c.id = sc.control_id JOIN systems s ON s.id = sc.system_id
     LEFT JOIN system_controls ps ON ps.system_id = sc.inherited_from AND ps.control_id = sc.control_id WHERE sc.owner_id = ? AND sc.included = 1 AND s.disposed_at IS NULL`, u.id)
    .filter((c) => vis(c.system_id)).map((c) => ({ system_id: c.system_id, system: c.system, acronym: c.acronym, control_id: c.control_id, label: c.label, title: c.title, impl: effImpl(c), assess: effAssess(c), need: controlNeed({ impl: effImpl(c), assess: effAssess(c), last_assessed: c.last_assessed, assess_frequency_days: c.assess_frequency_days, planned_date: c.planned_date, control_type: c.control_type }, day) }));
  const evidence = evidenceWaitingOn(u).toAnswer.filter((e) => vis(e.system_id));
  // Security tool findings assigned to this person, still to act on.
  const findings = all<{ id: number; system_id: number; system: string; acronym: string | null; title: string; type: string; severity: string | null; risk: number | null; status: string; due_date: string | null; exception_until: string | null; kev: number }>(
    `SELECT f.id, f.system_id, s.name AS system, s.acronym, f.title, f.type, f.severity, f.risk, f.status, f.due_date, f.exception_until, f.kev FROM integ_findings f JOIN systems s ON s.id = f.system_id
     WHERE f.owner_id = ? AND f.status IN ('Open','Exception','Fixed - pending verification') AND s.disposed_at IS NULL`, u.id)
    .filter((f) => vis(f.system_id)).map((f) => ({ ...f, state: findingState(f, day) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (b.risk ?? 0) - (a.risk ?? 0));
  const directives = myDirectiveWork(u, day).filter((x) => vis(x.r.system_id));
  const certs = myCertificates(u).filter((x) => vis(x.c.system_id));
  const facs = myFacilities(u).filter((x) => vis(x.f.system_id));
  return {
    certs,
    facs,
    directives,
    poams, controls: ctrls.filter((c) => c.need).sort((a, b) => ORDER[a.need!] - ORDER[b.need!] || a.label.localeCompare(b.label)), ownedControls: ctrls.length, evidence, findings,
    attention: poams.filter((p) => p.state === "Late" || p.state === "Due soon").length + ctrls.filter((c) => c.need === "Assessment overdue").length + findings.filter((f) => FINDING_ATTENTION.has(f.state)).length
      + directives.filter((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged" || x.k.state === "Due soon").length
      + certs.filter((x) => x.k.state === "Expired" || x.k.state === "Expiring").length
      + facs.filter((x) => x.k.tone === "bad").length,
  };
}

/** Owned POA&M items for the reminder digests. */
export const ownedPoams = () => all<{ id: number; system_id: number; system: string; weakness: string; scheduled_completion: string | null; owner_id: number }>(
  "SELECT p.id, p.system_id, s.name AS system, p.weakness, p.scheduled_completion, p.owner_id FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE p.owner_id IS NOT NULL AND p.status IN ('Open','Ongoing') AND s.disposed_at IS NULL");

/** Whether the person can own work on the system (the rule checkOwner enforces), without throwing. */
export function canOwn(systemId: number, ownerId: number) {
  try { checkOwner(systemId, ownerId); return true; } catch { return false; }
}

/**
 * Move everything a disabled account owns to another person (PS-4), system by system and only where the new owner can
 * own work under the usual rule; the rest stays and is counted. Administrators only (the caller checks).
 */
export function reassignOwned(a: User, fromId: number, toId: number) {
  const from = get<{ username: string; active: number }>("SELECT username, active FROM users WHERE id = ?", fromId);
  const to = get<{ username: string; display_name: string; active: number }>("SELECT username, display_name, active FROM users WHERE id = ?", toId);
  if (!from) throw new Error("User not found.");
  if (from.active) throw new Error("Disable the account first; this moves the work of disabled accounts only.");
  if (!to || !to.active) throw new Error("Choose an active person to take the work.");
  const kinds: { label: string; rows: { id: string | number; system_id: number }[]; set: (id: string | number, sid: number) => void; entity: string; may?: (sid: number) => boolean }[] = [
    { label: "POA&M item", entity: "poam", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM poam_items WHERE owner_id = ? AND status IN ('Open','Ongoing')", fromId), set: (id) => run("UPDATE poam_items SET owner_id = ?, updated_at = datetime('now') WHERE id = ?", toId, id) },
    { label: "control", entity: "control", rows: all<{ id: string; system_id: number }>("SELECT control_id AS id, system_id FROM system_controls WHERE owner_id = ?", fromId), set: (id, sid) => run("UPDATE system_controls SET owner_id = ? WHERE system_id = ? AND control_id = ?", toId, sid, id) },
    { label: "condition of authorization", entity: "condition", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM ato_conditions WHERE owner_id = ? AND status = 'Open'", fromId), set: (id) => run("UPDATE ato_conditions SET owner_id = ? WHERE id = ?", toId, id) },
    { label: "certificate", entity: "certificate", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM certificates WHERE owner_id = ? AND status = 'In use'", fromId), set: (id) => run("UPDATE certificates SET owner_id = ? WHERE id = ?", toId, id) },
    { label: "facility", entity: "facility", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM facilities WHERE owner_id = ? AND status <> 'Retired'", fromId), set: (id) => run("UPDATE facilities SET owner_id = ? WHERE id = ?", toId, id) },
    { label: "integration finding", entity: "integ_finding", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM integ_findings WHERE owner_id = ? AND system_id IS NOT NULL AND status IN ('Open','Fixed - pending verification')", fromId), set: (id) => run("UPDATE integ_findings SET owner_id = ? WHERE id = ?", toId, id) },
    { label: "evidence request", entity: "evidence_request", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM evidence_requests WHERE assignee_id = ? AND status IN ('Open','Returned')", fromId),
      set: (id) => run("UPDATE evidence_requests SET assignee_id = ? WHERE id = ?", toId, id),
      // Evidence is answered by the system team, as when a request is made.
      may: (sid) => !!get("SELECT 1 AS x FROM effective_roles WHERE system_id = ? AND user_id = ? AND role IN (" + EDITOR_ROLES.map(() => "?").join(",") + ")", sid, toId, ...EDITOR_ROLES) },
    { label: "assessment", entity: "assessment", rows: all<{ id: number; system_id: number }>("SELECT id, system_id FROM assessments WHERE assessor_id = ? AND status IN ('Planned','In Progress')", fromId),
      set: (id) => run("UPDATE assessments SET assessor_id = ? WHERE id = ?", toId, id), may: (sid) => isSca(sid, toId) },
  ];
  let moved = 0, kept = 0;
  const can = new Map<number, boolean>();
  tx(() => {
    for (const k of kinds) for (const r of k.rows) {
      if (!can.has(r.system_id)) can.set(r.system_id, canOwn(r.system_id, toId));
      if (!can.get(r.system_id) || (k.may && !k.may(r.system_id))) { kept++; continue; }
      k.set(r.id, r.system_id); moved++;
      audit(a, "Reassigned owned work", { system: r.system_id, entity: k.entity, id: r.id, details: { from: from.username, to: to.username, reason: "disabled account (PS-4)" } });
    }
  });
  if (moved) notifyUsers([toId], `${moved} item(s) reassigned to you`, `${a.display_name} reassigned to you ${moved} item(s) that ${from.username} owned (POA&M items, controls, conditions, certificates, facilities, integration findings, evidence requests or assessments).`, "/inbox#my-work");
  return { moved, kept, to: to.display_name };
}

/**
 * People an owner picker offers on the system, plus the record's current owner when they can no longer own work here
 * (account disabled, or no role left), labelled so the form shows them and saving doesn't drop the owner unseen.
 */
export function ownerChoices(systemId: number, current?: number | null | (number | null | undefined)[]): { id: number; name: string }[] {
  const people = assignable(systemId).map((p) => ({ id: p.id, name: p.display_name }));
  const ids = [...new Set((Array.isArray(current) ? current : [current]).filter((x): x is number => !!x && !people.some((p) => p.id === x)))];
  const extra = ids.flatMap((id) => {
    const o = get<{ display_name: string; active: number }>("SELECT display_name, active FROM users WHERE id = ?", id);
    return o ? [{ id, name: `${o.display_name} (${o.active ? "no role here now" : "account disabled"})` }] : [];
  });
  return [...people, ...extra];
}

const isSca = (systemId: number, userId: number) =>
  !!get("SELECT 1 AS x FROM effective_roles e JOIN users u ON u.id = e.user_id WHERE e.system_id = ? AND e.user_id = ? AND e.role = 'SCA' AND u.active = 1", systemId, userId);

/** Active SCAs on the system for an assessor picker, plus the current assessor (labelled) if they no longer qualify. */
export function assessorChoices(systemId: number, currentId?: number | null): { id: number; display_name: string }[] {
  const scas = all<{ id: number; display_name: string }>(
    "SELECT DISTINCT u.id, u.display_name FROM effective_roles e JOIN users u ON u.id = e.user_id WHERE e.system_id = ? AND e.role = 'SCA' AND u.active = 1 ORDER BY u.display_name COLLATE NOCASE", systemId);
  if (!currentId || scas.some((s) => s.id === currentId)) return scas;
  const o = get<{ display_name: string; active: number }>("SELECT display_name, active FROM users WHERE id = ?", currentId);
  return o ? [...scas, { id: currentId, display_name: `${o.display_name} (${o.active ? "not an SCA here" : "account disabled"})` }] : scas;
}

/** A new or changed assessor must be an active SCA on the system; an unchanged one is kept. */
export function checkAssessor(systemId: number, assessorId: number | null, was?: number | null) {
  if (assessorId && assessorId !== was && !isSca(systemId, assessorId)) throw new Error("The assessor needs an active account and the SCA role on this system.");
}
