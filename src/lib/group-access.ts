import "server-only";
import { all, get, run, tx } from "./db";
import { roleChanges, type Desired } from "./group-map-core";
import { audit, type User } from "./auth";

/** Grant what the groups give; revoke only what groups gave earlier. The last active administrator is never removed. */
export function applyGroupAccess(user: User & { admin_source?: string | null }, d: Desired, source: "sso" | "ldap" = "sso") {
  const changes: string[] = [];
  tx(() => {
    const me = get<{ is_admin: number; admin_source: string | null }>("SELECT is_admin, admin_source FROM users WHERE id = ?", user.id)!;
    if (d.admin && !me.is_admin) { run("UPDATE users SET is_admin = 1, admin_source = ? WHERE id = ?", source, user.id); changes.push("granted administrator"); }
    else if (!d.admin && me.is_admin && me.admin_source === source) {
      const others = get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1 AND id <> ?", user.id)!.n;
      if (others) { run("UPDATE users SET is_admin = 0, admin_source = NULL WHERE id = ?", user.id); changes.push("removed administrator"); }
      else changes.push("kept administrator: no other active administrator");
    }
    const current = all<{ system_id: number; role: string; source: string }>("SELECT system_id, role, source FROM system_roles WHERE user_id = ?", user.id);
    const { grant, revoke } = roleChanges(current, d.roles, source);
    for (const k of grant) { const [sid, role] = k.split("|"); run("INSERT INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", Number(sid), user.id, role, source); changes.push(`granted ${role} on system ${sid}`); }
    for (const k of revoke) { const [sid, role] = k.split("|"); run("DELETE FROM system_roles WHERE system_id = ? AND user_id = ? AND role = ? AND source = ?", Number(sid), user.id, role, source); changes.push(`removed ${role} on system ${sid}`); }
    // Unit roles follow the same rule: only grants the groups made are ever removed.
    const units = all<{ system_id: number; role: string; source: string }>("SELECT org_unit_id AS system_id, role, source FROM org_roles WHERE user_id = ?", user.id);
    const u2 = roleChanges(units, d.unitRoles, source);
    for (const k of u2.grant) { const [uid, role] = k.split("|"); run("INSERT INTO org_roles(org_unit_id, user_id, role, source) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", Number(uid), user.id, role, source); changes.push(`granted ${role} on unit ${uid}`); }
    for (const k of u2.revoke) { const [uid, role] = k.split("|"); run("DELETE FROM org_roles WHERE org_unit_id = ? AND user_id = ? AND role = ? AND source = ?", Number(uid), user.id, role, source); changes.push(`removed ${role} on unit ${uid}`); }
  });
  if (changes.length) audit(user, source === "ldap" ? "Roles synchronized from directory groups" : "Roles synchronized from identity-provider groups", { details: changes });
}
