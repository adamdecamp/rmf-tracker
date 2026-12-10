import "server-only";
import { all, get, run, getSetting, setSetting } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { audit, type User } from "./auth";
import { SYSTEM_ROLES } from "./rmf";
import { isoDate } from "./inventory-core";
import { appointmentRoles, appointmentCheck, roleConflicts, appointmentKey, type Appointment, type Holder } from "./appointments-core";
export * from "./appointments-core";

export type AppointmentRow = Appointment & { artifact_title: string | null; updated_by_name: string | null; updated_at: string | null };

const KNOWN = SYSTEM_ROLES.map((r) => r.id).filter((r) => r !== "VIEW");
/** Roles the organization requires to be appointed in writing. */
export const requiredAppointmentRoles = () => appointmentRoles(getSetting("appointment_roles"), KNOWN);

/** Active people holding roles on the system, directly or through an organization unit. */
export const roleHolders = (systemId: number) => perSystem("roleHolders", systemId,
  () => all<Holder>("SELECT DISTINCT er.user_id, er.role, u.display_name AS name FROM effective_roles er JOIN users u ON u.id = er.user_id WHERE er.system_id = ? AND u.active = 1 ORDER BY er.role, u.display_name", systemId),
  () => bySystemId(all<Holder & { system_id: number }>("SELECT DISTINCT er.system_id, er.user_id, er.role, u.display_name AS name FROM effective_roles er JOIN users u ON u.id = er.user_id WHERE u.active = 1 ORDER BY er.system_id, er.role, u.display_name"), true), []);

export function appointments(systemId: number): Map<string, AppointmentRow> {
  const sql = `SELECT a.*, t.title AS artifact_title, u.display_name AS updated_by_name FROM role_appointments a
    LEFT JOIN artifacts t ON t.id = a.artifact_id AND t.system_id = a.system_id LEFT JOIN users u ON u.id = a.updated_by`;
  const rows = perSystem("appointments", systemId, () => all<AppointmentRow>(`${sql} WHERE a.system_id = ?`, systemId),
    () => bySystemId(all<AppointmentRow & { system_id: number }>(sql)), []);
  return new Map(rows.map((r) => [appointmentKey(r.user_id, r.role), r]));
}

export function appointmentPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const holders = roleHolders(systemId), appts = appointments(systemId), roles = requiredAppointmentRoles();
  return { holders, appts, roles, today, check: appointmentCheck(holders, appts, roles, today), conflicts: roleConflicts(holders) };
}

/** Record or replace the written appointment of someone who holds the role on the system. */
export function saveAppointment(u: User, systemId: number, x: { user_id: number; role: string; signed_on: string; appointed_by: string; reference: string; artifact_id: number | null; expires_on: string }) {
  if (!get("SELECT 1 AS x FROM effective_roles WHERE system_id = ? AND user_id = ? AND role = ?", systemId, x.user_id, x.role)) throw new Error("That person does not hold that role on this system.");
  const date = (v: string, label: string) => { try { return isoDate(v); } catch { throw new Error(`${label}: enter a date.`); } };
  const signed = date(x.signed_on, "Signed"), ends = date(x.expires_on, "Ends");
  if (!signed) throw new Error("Enter the date the appointment was signed.");
  if (signed > new Date().toISOString().slice(0, 10)) throw new Error("The signed date is in the future.");
  if (ends && ends <= signed) throw new Error("The appointment must end after it is signed.");
  const art = x.artifact_id && get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", x.artifact_id, systemId) ? x.artifact_id : null;
  run(`INSERT INTO role_appointments(system_id, user_id, role, signed_on, appointed_by, reference, artifact_id, expires_on, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,datetime('now'))
       ON CONFLICT(system_id, user_id, role) DO UPDATE SET signed_on = excluded.signed_on, appointed_by = excluded.appointed_by, reference = excluded.reference, artifact_id = excluded.artifact_id,
       expires_on = excluded.expires_on, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    systemId, x.user_id, x.role, signed, x.appointed_by.trim().slice(0, 300), x.reference.trim().slice(0, 200), art, ends, u.id);
  audit(u, "Recorded role appointment", { system: systemId, entity: "appointment", id: `${x.user_id}:${x.role}`, details: { user_id: x.user_id, role: x.role, signed_on: signed, expires_on: ends, artifact_id: art } });
}

export function removeAppointment(u: User, systemId: number, userId: number, role: string) {
  const r = run("DELETE FROM role_appointments WHERE system_id = ? AND user_id = ? AND role = ?", systemId, userId, role);
  if (Number(r.changes)) audit(u, "Removed role appointment", { system: systemId, entity: "appointment", id: `${userId}:${role}`, details: { user_id: userId, role } });
}

export function setAppointmentRoles(u: User, roles: string[]) {
  const keep = roles.filter((r) => KNOWN.includes(r as (typeof KNOWN)[number]));
  setSetting("appointment_roles", keep.join(","));
  audit(u, "Set roles that need a written appointment", { details: { roles: keep } });
  return keep;
}

/** The roles that own, manage or operate the system (SO, ISSM, ISSO) that this person also holds on it: an assessor holding any is not independent (CA-2(1)). */
export const owningRolesOf = (systemId: number, userId: number | null) => (userId
  ? all<{ role: string }>("SELECT DISTINCT role FROM effective_roles WHERE system_id = ? AND user_id = ? AND role IN ('SO','ISSM','ISSO') ORDER BY CASE role WHEN 'SO' THEN 0 WHEN 'ISSM' THEN 1 ELSE 2 END", systemId, userId).map((r) => r.role)
  : []);

/** A role code as it reads in a sentence. */
export const roleWord = (r: string) => (r === "SO" ? "system owner" : r);

/** How a report describes the assessor's independence, given the assessment's flag and the roles the assessor holds. */
export const independenceText = (flag: number, roles: string[]) =>
  roles.length ? ` (${flag ? "marked independent, but " : ""}also the ${roles.map(roleWord).join(" and ")} on this system, so not independent)` : flag ? " (independent)" : "";
