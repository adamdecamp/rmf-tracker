// Organization hierarchy (for example Component > Command > Program Office): tree helpers and checks. Pure.
// Roles granted on a unit apply to every system in that unit and in the units below it.

export type Unit = { id: number; parent_id: number | null; name: string };
export type TreeNode = Unit & { depth: number; path: string };

/** Units in display order (parents before children, siblings by name), with depth and a "A › B › C" path. */
export function flatTree(units: Unit[]): TreeNode[] {
  const kids = new Map<number | null, Unit[]>();
  for (const u of units) { const k = u.parent_id ?? null; if (!kids.has(k)) kids.set(k, []); kids.get(k)!.push(u); }
  for (const l of kids.values()) l.sort((a, b) => a.name.localeCompare(b.name));
  const ids = new Set(units.map((u) => u.id));
  const out: TreeNode[] = [];
  const seen = new Set<number>();
  const walk = (parent: number | null, depth: number, path: string) => {
    for (const u of kids.get(parent) ?? []) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      const p = path ? `${path} › ${u.name}` : u.name;
      out.push({ ...u, depth, path: p });
      walk(u.id, depth + 1, p);
    }
  };
  walk(null, 0, "");
  // Units whose parent is missing are shown at the top level rather than lost.
  for (const u of units) if (!seen.has(u.id) && (u.parent_id == null || !ids.has(u.parent_id))) { seen.add(u.id); out.push({ ...u, depth: 0, path: u.name }); walk(u.id, 1, u.name); }
  return out;
}

/** The unit and every unit below it. */
export function descendants(units: Unit[], id: number): Set<number> {
  const out = new Set<number>([id]);
  let grew = true;
  while (grew) { grew = false; for (const u of units) if (u.parent_id != null && out.has(u.parent_id) && !out.has(u.id)) { out.add(u.id); grew = true; } }
  return out;
}

/** The unit and every unit above it, nearest first. */
export function ancestors(units: Unit[], id: number): number[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const out: number[] = [];
  for (let cur = byId.get(id); cur && !out.includes(cur.id); cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined) out.push(cur.id);
  return out;
}

/** A unit cannot be moved under itself or under one of its own descendants. */
export function moveProblem(units: Unit[], id: number, newParent: number | null) {
  if (newParent == null) return null;
  if (!units.some((u) => u.id === newParent)) return "That parent unit does not exist.";
  if (descendants(units, id).has(newParent)) return "A unit cannot be placed under itself or one of its own sub-units.";
  return null;
}

export function deleteProblem(o: { children: number; systems: number; roles: number }) {
  if (o.children) return "Move or delete its sub-units first.";
  if (o.systems) return "Move its systems to another unit first.";
  if (o.roles) return "Remove the roles granted on it first.";
  return null;
}

export const nameProblem = (name: string) => (!name.trim() ? "Name the unit." : name.trim().length > 120 ? "Keep the name under 120 characters." : null);
