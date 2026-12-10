// Matching a name typed in an imported spreadsheet to one record. Pure.

/** The items whose name equals the text, ignoring case and surrounding spaces: one is a match, more is ambiguous. */
export function named<T>(items: T[], name: (x: T) => string, text: string): { hit: T | undefined; count: number } {
  const t = text.trim().toLowerCase();
  const found = t ? items.filter((x) => name(x).trim().toLowerCase() === t) : [];
  return { hit: found.length === 1 ? found[0] : undefined, count: found.length };
}

/**
 * A person by username (unique), or else by display name. Two people can share a display name, so a display name
 * that fits more than one is ambiguous and matches no one.
 */
export function personNamed<P extends { username: string; display_name: string }>(people: P[], text: string) {
  const byUser = named(people, (p) => p.username, text);
  return byUser.hit ? byUser : named(people, (p) => p.display_name, text);
}
