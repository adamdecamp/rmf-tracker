// Small type guards shared across the app. No imports, so any module, core or not, client or server, can use them.

/**
 * Whether a value is one of a fixed list, such as an `as const` list of statuses. Unlike `(LIST as readonly
 * string[]).includes(v)`, it needs no cast and narrows `v` to the list's members.
 */
export function isOneOf<T extends string>(list: readonly T[], v: string | null | undefined): v is T {
  return list.some((x) => x === v);
}
