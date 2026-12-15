// Small type guards shared across the app. No imports, so any module, core or not, client or server, can use them.

/**
 * Whether a value is one of a fixed list, such as an `as const` list of statuses. Unlike `(LIST as readonly
 * string[]).includes(v)`, it needs no cast and narrows `v` to the list's members.
 */
export function isOneOf<T extends string>(list: readonly T[], v: string | null | undefined): v is T {
  return list.some((x) => x === v);
}

/** Whether a value is a plain object (not null, not an array), so its fields can be read and checked one by one. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Whether a value is any non-null object, arrays included: the loose check parsers use before reading fields. */
export function isObjectLike(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** A field of an unchecked object when it is a string, else undefined. */
export function strField(v: unknown, key: string): string | undefined {
  if (!isRecord(v)) return undefined;
  const x = v[key];
  return typeof x === "string" ? x : undefined;
}

/** The message of a caught value: an Error's message, or the value as text. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
