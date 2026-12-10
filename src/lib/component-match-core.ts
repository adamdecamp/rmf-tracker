/**
 * Components looked up by name, case and surrounding spaces ignored. A name that more than one component shares maps to
 * null, so an import can say the name is ambiguous instead of linking whichever of them came last.
 */
export function componentsByName(components: { id: number; name: string }[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const c of components) {
    const k = c.name.trim().toLowerCase();
    out.set(k, out.has(k) && out.get(k) !== c.id ? null : c.id);
  }
  return out;
}

/** The component a file names, or why it isn't linked. */
export function matchComponent(byName: Map<string, number | null>, name: string): { id: number } | { why: "missing" | "ambiguous" } {
  const hit = byName.get(name.trim().toLowerCase());
  return hit === undefined ? { why: "missing" } : hit === null ? { why: "ambiguous" } : { id: hit };
}
