import "server-only";
import { all, get, run } from "./db";
import { audit, requireAdmin, type User } from "./auth";
import { SYSTEM_ROLES } from "./rmf";
import { flatTree, descendants, moveProblem, deleteProblem, nameProblem, type Unit } from "./org-core";
export * from "./org-core";

export const units = () => all<Unit>("SELECT id, parent_id, name FROM org_units");
export const unitTree = () => flatTree(units());
export const unitPath = (id: number | null) => (id ? unitTree().find((u) => u.id === id)?.path ?? null : null);

export type UnitRole = { org_unit_id: number; user_id: number; role: string; source: string; display_name: string; username: string; active: number };
export const unitRoles = () => all<UnitRole>("SELECT r.org_unit_id, r.user_id, r.role, r.source, u.display_name, u.username, u.active FROM org_roles r JOIN users u ON u.id = r.user_id ORDER BY r.role, u.display_name");
export const systemsByUnit = () => all<{ id: number; name: string; org_unit_id: number | null }>("SELECT id, name, org_unit_id FROM systems WHERE disposed_at IS NULL ORDER BY name");

/** System IDs in the unit and every unit below it. */
export function systemIdsUnder(unitId: number) {
  const set = descendants(units(), unitId);
  return new Set(all<{ id: number; org_unit_id: number | null }>("SELECT id, org_unit_id FROM systems").filter((s) => s.org_unit_id != null && set.has(s.org_unit_id)).map((s) => s.id));
}

const unit = (id: number) => { const u = get<Unit>("SELECT id, parent_id, name FROM org_units WHERE id = ?", id); if (!u) throw new Error("Unit not found."); return u; };

export async function createUnit(name: string, parentId: number | null) {
  const a = await requireAdmin();
  const p = nameProblem(name); if (p) throw new Error(p);
  if (parentId) unit(parentId);
  const id = Number(run("INSERT INTO org_units(name, parent_id) VALUES (?,?)", name.trim(), parentId).lastInsertRowid);
  audit(a, "Created organization unit", { entity: "org_unit", id, details: { name: name.trim(), parent: parentId } });
  return id;
}

export async function updateUnit(id: number, name: string, parentId: number | null) {
  const a = await requireAdmin();
  const cur = unit(id);
  const p = nameProblem(name) ?? moveProblem(units(), id, parentId); if (p) throw new Error(p);
  run("UPDATE org_units SET name = ?, parent_id = ? WHERE id = ?", name.trim(), parentId, id);
  audit(a, "Updated organization unit", { entity: "org_unit", id, details: { name: name.trim(), from_parent: cur.parent_id, parent: parentId } });
}

export async function deleteUnit(id: number) {
  const a = await requireAdmin();
  const cur = unit(id);
  const c = (sql: string) => get<{ n: number }>(sql, id)!.n;
  const p = deleteProblem({ children: c("SELECT COUNT(*) AS n FROM org_units WHERE parent_id = ?"), systems: c("SELECT COUNT(*) AS n FROM systems WHERE org_unit_id = ?"), roles: c("SELECT COUNT(*) AS n FROM org_roles WHERE org_unit_id = ?") });
  if (p) throw new Error(p);
  run("DELETE FROM org_units WHERE id = ?", id);
  audit(a, "Deleted organization unit", { entity: "org_unit", id, details: { name: cur.name } });
}

/** Grant a role on a unit: it applies to every system in the unit and below (for example an AO for a whole command). */
export async function grantUnitRole(unitId: number, userId: number, role: string) {
  const a = await requireAdmin();
  const un = unit(unitId);
  if (!SYSTEM_ROLES.some((r) => r.id === role)) throw new Error("Choose a role.");
  const target = get<{ username: string; active: number }>("SELECT username, active FROM users WHERE id = ?", userId);
  if (!target) throw new Error("User not found.");
  if (!target.active) throw new Error("That account is disabled.");
  run("INSERT INTO org_roles(org_unit_id, user_id, role, granted_by, source) VALUES (?,?,?,?, 'manual') ON CONFLICT(org_unit_id, user_id, role) DO UPDATE SET source = 'manual', granted_by = excluded.granted_by", unitId, userId, role, a.id);
  audit(a, "Granted organization role", { entity: "user", id: target.username, details: { unit: un.name, role, systems: systemIdsUnder(unitId).size } });
}

export async function revokeUnitRole(unitId: number, userId: number, role: string) {
  const a = await requireAdmin();
  const un = unit(unitId);
  const target = get<{ username: string }>("SELECT username FROM users WHERE id = ?", userId);
  run("DELETE FROM org_roles WHERE org_unit_id = ? AND user_id = ? AND role = ?", unitId, userId, role);
  audit(a, "Removed organization role", { entity: "user", id: target?.username ?? String(userId), details: { unit: un.name, role } });
}

/** Place a system in a unit (administrators only, because it changes who can see and act on the system). */
export async function setSystemUnit(u: User, systemId: number, unitId: number | null) {
  const a = await requireAdmin();
  if (unitId) unit(unitId);
  const before = get<{ org_unit_id: number | null; name: string }>("SELECT org_unit_id, name FROM systems WHERE id = ?", systemId);
  if (!before) throw new Error("System not found.");
  run("UPDATE systems SET org_unit_id = ?, updated_at = datetime('now') WHERE id = ?", unitId, systemId);
  audit(a, "Moved system to organization unit", { system: systemId, details: { from: unitPath(before.org_unit_id), to: unitPath(unitId) } });
  void u;
}

/** Units as the SSO group map refers to them (name and full path). */
export const unitRefs = () => unitTree().map((u) => ({ id: u.id, name: u.name, path: u.path }));
