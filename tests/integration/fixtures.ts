// Fixtures for database-backed tests: users, systems, roles, business units and connectors in the test database.
// Every value is synthetic. Passwords are never used: tests act as a user object directly.
import { get, run } from "../../src/lib/db.ts";
import type { User } from "../../src/lib/auth.ts";

let n = 0;
export function user(o: { admin?: boolean; name?: string } = {}): User {
  n++;
  const username = `${o.name ?? "tester"}${n}.test`;
  const id = Number(run("INSERT INTO users(username, display_name, password_hash, is_admin) VALUES (?,?,?,?)", username, `Test User ${n}`, "not-a-real-hash", o.admin ? 1 : 0).lastInsertRowid);
  return { id, username, display_name: `Test User ${n}`, email: null, is_admin: o.admin ? 1 : 0, active: 1 };
}

export function system(name: string, unitId: number | null = null) {
  const id = Number(run("INSERT INTO systems(name) VALUES (?)", name).lastInsertRowid);
  if (unitId) run("UPDATE systems SET org_unit_id = ? WHERE id = ?", unitId, id);
  return id;
}

export function unit(name: string, parent: number | null = null) {
  return Number(run("INSERT INTO org_units(name, parent_id) VALUES (?,?)", name, parent).lastInsertRowid);
}

export function role(u: User, systemId: number, r: string) {
  run("INSERT INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?, 'manual')", systemId, u.id, r);
}

export function unitRole(u: User, unitId: number, r: string) {
  run("INSERT INTO org_roles(org_unit_id, user_id, role) VALUES (?,?,?)", unitId, u.id, r);
}

export function connector(o: { impl: string; product: string; system_id?: number | null; config?: Record<string, string>; schedule?: number | null; name?: string }) {
  return Number(run("INSERT INTO integ_connectors(product, impl, name, config, schedule_minutes, system_id) VALUES (?,?,?,?,?,?)",
    o.product, o.impl, o.name ?? `TEST ${o.impl}`, JSON.stringify(o.config ?? {}), o.schedule ?? null, o.system_id ?? null).lastInsertRowid);
}

export const count = (sql: string, ...args: (string | number | null)[]) => get<{ n: number }>(`SELECT COUNT(*) n FROM (${sql})`, ...args)!.n;
