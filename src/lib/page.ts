import "server-only";
import { notFound } from "next/navigation";
import { requireUser, canView, systemRoles, hasRole, type User } from "./auth";
import { getSystem, type System } from "./systems";
import { EDITOR_ROLES, type RoleId } from "./rmf";

import { all } from "./db";
export async function loadSystem(params: Promise<{ id: string }>): Promise<{ u: User; sys: System; roles: RoleId[]; can: (r: RoleId[]) => boolean; edit: boolean }> {
  const { id } = await params;
  const u = await requireUser();
  const sys = getSystem(Number(id));
  if (!sys || !canView(u, sys.id)) notFound();
  const roles = systemRoles(u.id, sys.id);
  const can = (r: RoleId[]) => hasRole(u, sys.id, r);
  return { u, sys, roles, can, edit: can(EDITOR_ROLES) };
}

/**
 * Where a control reference should link on a system's pages: its control page when the system has a row for it (selected
 * or tailored out), otherwise the catalog entry. A control with no row has no control page, so linking there gives a 404:
 * a POA&M item or artifact can name a control the baseline never selected, or one removed later.
 */
export function controlLinker(systemId: number) {
  const rows = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", systemId).map((r) => r.control_id));
  return (controlId: string) => (rows.has(controlId) ? `/systems/${systemId}/controls/${controlId}` : `/catalog/${controlId}`);
}
