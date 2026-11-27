import "server-only";
import { notFound } from "next/navigation";
import { requireUser, canView, systemRoles, hasRole, type User } from "./auth";
import { getSystem, type System } from "./systems";
import { EDITOR_ROLES, type RoleId } from "./rmf";

export async function loadSystem(params: Promise<{ id: string }>): Promise<{ u: User; sys: System; roles: RoleId[]; can: (r: RoleId[]) => boolean; edit: boolean }> {
  const { id } = await params;
  const u = await requireUser();
  const sys = getSystem(Number(id));
  if (!sys || !canView(u, sys.id)) notFound();
  const roles = systemRoles(u.id, sys.id);
  const can = (r: RoleId[]) => hasRole(u, sys.id, r);
  return { u, sys, roles, can, edit: can(EDITOR_ROLES) };
}
