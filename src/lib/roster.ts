import "server-only";
import crypto from "node:crypto";
import { all, run, tx } from "./db";
import { audit, hashPassword, type User } from "./auth";
import { roleConflicts } from "./access-core";
import { keyMap, parseRoster, planRoster, rosterCsv, type Ctx } from "./roster-core";
export * from "./roster-core";

function context(): Ctx {
  const users = all<{ id: number; username: string; display_name: string; email: string | null; cert_edipi: string | null; cert_upn: string | null; active: number }>("SELECT id, username, display_name, email, cert_edipi, cert_upn, active FROM users");
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL");
  // A name or acronym shared by two systems (or one's name and another's acronym) is ambiguous, and refused on import.
  const sysKeys = keyMap(systems.flatMap((s) => [[s.name, s.id], ...(s.acronym ? [[s.acronym, s.id]] : [])] as [string, number][]));
  const roles = all<{ username: string; system_id: number; role: string }>("SELECT u.username, r.system_id, r.role FROM system_roles r JOIN users u ON u.id = r.user_id");
  const unitRoles = all<{ username: string; org_unit_id: number; role: string }>("SELECT u.username, r.org_unit_id, r.role FROM org_roles r JOIN users u ON u.id = r.user_id");
  const eff = all<{ username: string; system_id: number; role: string }>("SELECT DISTINCT u.username, e.system_id, e.role FROM effective_roles e JOIN users u ON u.id = e.user_id");
  return {
    users: new Map(users.map((u) => [u.username.toLowerCase(), { id: u.id, name: u.display_name, email: u.email, edipi: u.cert_edipi, upn: u.cert_upn, active: !!u.active }])),
    edipiOwner: new Map(users.filter((u) => u.cert_edipi).map((u) => [u.cert_edipi!, u.username.toLowerCase()])),
    upnOwner: new Map(users.filter((u) => u.cert_upn).map((u) => [u.cert_upn!.toLowerCase(), u.username.toLowerCase()])),
    systems: sysKeys,
    units: keyMap(all<{ id: number; name: string }>("SELECT id, name FROM org_units").map((x) => [x.name, x.id])),
    held: new Set([...roles.map((r) => `${r.username.toLowerCase()}|${r.system_id}|${r.role}`), ...unitRoles.map((r) => `${r.username.toLowerCase()}|unit:${r.org_unit_id}|${r.role}`)]),
    conflicts: roleConflicts,
    heldOn: (user, sid) => eff.filter((r) => r.username.toLowerCase() === user && r.system_id === sid).map((r) => r.role),
  };
}

/** Check or apply a roster. With errors nothing is applied; with `checkOnly` nothing is applied either. */
export function importRoster(a: User, rows: string[][], checkOnly: boolean) {
  if (!a.is_admin) throw new Error("Only an administrator can import accounts.");
  const parsed = parseRoster(rows);
  const ctx = context();
  const plan = planRoster(parsed.entries, ctx);
  const errors = [...parsed.errors, ...plan.errors];
  if (errors.length) throw new Error(`Nothing was imported. ${errors.length} problem(s): ${errors.slice(0, 8).join(" ")}${errors.length > 8 ? " …" : ""}`);
  const counts = (verb: (x: string) => string) => `${plan.create.length} account(s) ${verb("create")}, ${plan.update.length} ${verb("update")}, ${plan.grants.length} system role(s) and ${plan.unitGrants.length} unit role(s) ${verb("grant")}, ${plan.unchanged} unchanged.`;
  const warn = plan.warnings.length ? ` Warnings: ${plan.warnings.slice(0, 6).join(" ")}${plan.warnings.length > 6 ? " …" : ""}` : "";
  if (checkOnly) return `Check only, nothing changed: ${counts((v) => `to ${v}`)}${warn}`;
  tx(() => {
    const ids = new Map([...ctx.users].map(([k, v]) => [k, v.id]));
    for (const e of plan.create) {
      // No usable password: the person signs in with CAC/PIV or single sign-on, or an administrator sets one.
      const id = Number(run("INSERT INTO users(username, display_name, email, password_hash, cert_edipi, cert_upn, cert_bound_at) VALUES (?,?,?,?,?,?, CASE WHEN ? IS NULL AND ? IS NULL THEN NULL ELSE datetime('now') END)",
        e.username, e.name || e.username, e.email || null, hashPassword(crypto.randomBytes(32).toString("base64url")), e.edipi || null, e.upn || null, e.edipi || null, e.upn || null).lastInsertRowid);
      ids.set(e.username.toLowerCase(), id);
      audit(a, "Created user (roster import)", { entity: "user", id: e.username, details: { email: e.email || undefined, edipi: e.edipi || undefined, upn: e.upn || undefined } });
    }
    for (const { entry: e, fields } of plan.update) {
      const id = ids.get(e.username.toLowerCase())!;
      if (fields.includes("name")) run("UPDATE users SET display_name = ? WHERE id = ?", e.name, id);
      if (fields.includes("email")) run("UPDATE users SET email = ? WHERE id = ?", e.email, id);
      if (fields.includes("DoD ID")) run("UPDATE users SET cert_edipi = ?, cert_bound_at = COALESCE(cert_bound_at, datetime('now')) WHERE id = ?", e.edipi, id);
      if (fields.includes("UPN")) run("UPDATE users SET cert_upn = ?, cert_bound_at = COALESCE(cert_bound_at, datetime('now')) WHERE id = ?", e.upn, id);
      audit(a, "Updated user (roster import)", { entity: "user", id: e.username, details: { fields } });
    }
    for (const g of plan.grants) {
      run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?, 'manual')", g.systemId, ids.get(g.username.toLowerCase())!, g.role);
      audit(a, "Assigned role (roster import)", { system: g.systemId, entity: "user", id: g.username, details: { role: g.role } });
    }
    for (const g of plan.unitGrants) {
      run("INSERT OR IGNORE INTO org_roles(org_unit_id, user_id, role, granted_by, source) VALUES (?,?,?,?, 'manual')", g.unitId, ids.get(g.username.toLowerCase())!, g.role, a.id);
      audit(a, "Granted unit role (roster import)", { entity: "org_unit", id: g.unitId, details: { user: g.username, role: g.role } });
    }
  });
  audit(a, "Imported account roster", { details: { created: plan.create.length, updated: plan.update.length, roles: plan.grants.length, unitRoles: plan.unitGrants.length, unchanged: plan.unchanged, warnings: plan.warnings.length || undefined } });
  return `Imported: ${counts((v) => ({ create: "created", update: "updated", grant: "granted" })[v]!)}${warn}`;
}

/** Every account with its directly assigned roles, in the import's columns. */
export function exportRoster() {
  const users = all<{ id: number; username: string; display_name: string; email: string | null; cert_edipi: string | null; cert_upn: string | null }>("SELECT id, username, display_name, email, cert_edipi, cert_upn FROM users ORDER BY username");
  // The acronym, unless another system shares it (as an acronym or a name): then the full name, so the file imports back to the same system.
  const sr = all<{ user_id: number; label: string; role: string }>(`SELECT r.user_id, CASE WHEN NULLIF(s.acronym, '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM systems o WHERE o.id <> s.id AND o.disposed_at IS NULL
      AND (lower(o.acronym) = lower(s.acronym) OR lower(o.name) = lower(s.acronym))) THEN s.acronym ELSE s.name END AS label, r.role
    FROM system_roles r JOIN systems s ON s.id = r.system_id WHERE s.disposed_at IS NULL ORDER BY label, r.role`);
  const ur = all<{ user_id: number; name: string; role: string }>("SELECT r.user_id, o.name, r.role FROM org_roles r JOIN org_units o ON o.id = r.org_unit_id ORDER BY o.name, r.role");
  return rosterCsv(users.map((u) => ({
    username: u.username, name: u.display_name, email: u.email, edipi: u.cert_edipi, upn: u.cert_upn,
    roles: sr.filter((r) => r.user_id === u.id).map((r) => `${r.label}:${r.role}`).join("; "),
    unitRoles: ur.filter((r) => r.user_id === u.id).map((r) => `${r.name}:${r.role}`).join("; "),
  })));
}
