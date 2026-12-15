// Matching a component named in an imported spreadsheet to the system's inventory. Pure.

/**
 * A lookup by component name, ignoring case and surrounding spaces. Inventory names need not be unique, so a name that
 * fits more than one component is reported as ambiguous rather than linked to whichever came last.
 */
export function componentByName(components: { id: number; name: string }[]) {
  const ids = new Map<string, number[]>();
  for (const c of components) { const k = c.name.trim().toLowerCase(); ids.set(k, [...(ids.get(k) ?? []), c.id]); }
  return (name: string): { id: number | null; count: number } => {
    const found = ids.get(name.trim().toLowerCase()) ?? [];
    return { id: found.length === 1 ? (found[0] ?? null) : null, count: found.length };
  };
}

/** The note for a row whose component could not be linked, or null when it was linked or none was named. */
export function unlinkedNote(row: number, name: string, count: number) {
  if (!name || count === 1) return null;
  return count === 0
    ? `Row ${row}: component "${name}" is not in the inventory; left unlinked.`
    : `Row ${row}: ${count} inventory components are named "${name}"; left unlinked. Link it by hand.`;
}
