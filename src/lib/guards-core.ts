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

/**
 * Reads a path through unchecked data the way an optional chain does: `dig(x, "a", 0, "b")` is `x?.a?.[0]?.b`, with
 * undefined as soon as a step is null or undefined.
 */
export function dig(v: unknown, ...path: (string | number)[]): unknown {
  let cur = v;
  for (const k of path) {
    if (cur == null) return undefined;
    // Object() boxes a primitive the way property access does, so "abc".length still reads 3 as in the chain.
    cur = (Object(cur) as Record<string | number, unknown>)[k];
  }
  return cur;
}

/** An unchecked value as an object whose fields can be read, or an empty object when it isn't one (`v ?? {}`). */
export function asRecord(v: unknown): Record<string, unknown> {
  return isObjectLike(v) ? v : {};
}

/** An unchecked value as an array, or an empty one when it isn't an array (`Array.isArray(v) ? v : []`). */
export function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** An unchecked value as text, or null when it is null or undefined (`v ?? null` for a text field). */
export function textOrNull(v: unknown): string | null {
  return v == null ? null : String(v);
}

/** An unchecked value when it is an array, else null (`Array.isArray(v) ? v : null`). */
export function arrayOrNull(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null;
}

/** The field types readItems can check. "string|null" also accepts null. */
type FieldKind = "string" | "number" | "boolean" | "string|null" | "number|null";
type KindType<K extends FieldKind> = K extends "string" ? string : K extends "number" ? number : K extends "boolean" ? boolean : K extends "string|null" ? string | null : number | null;
type FieldSpec = Record<string, FieldKind>;
/** The type readItems returns for a spec: required fields always present, optional ones present only when valid. */
export type ReadShape<R extends FieldSpec, O extends FieldSpec> = { [K in keyof R]: KindType<R[K]> } & { [K in keyof O]?: KindType<O[K]> };

const kindOk = (k: FieldKind, v: unknown) =>
  k === "string" ? typeof v === "string"
  : k === "number" ? typeof v === "number" && Number.isFinite(v)
  : k === "boolean" ? typeof v === "boolean"
  : k === "string|null" ? v === null || typeof v === "string"
  : v === null || (typeof v === "number" && Number.isFinite(v));

/**
 * Reads a list of unchecked records (an API response's items) against a field spec: an item is kept only when it is an
 * object whose required fields have the stated types, and an optional field is copied only when its type is right.
 * Fields the spec doesn't name are dropped. A small in-house stand-in for a validation library (CONTRIBUTING: no new
 * dependencies without discussion); the returned type is derived from the spec.
 */
export function readItems<R extends FieldSpec, O extends FieldSpec>(items: unknown[], required: R, optional: O): ReadShape<R, O>[] {
  const out: ReadShape<R, O>[] = [];
  for (const it of items) {
    if (!isRecord(it)) continue;
    if (!Object.entries(required).every(([k, kind]) => kindOk(kind, it[k]))) continue;
    const o: Record<string, unknown> = {};
    for (const [k, kind] of [...Object.entries(required), ...Object.entries(optional)]) if (kindOk(kind, it[k])) o[k] = it[k];
    // Every required field was checked above and each optional one only copied when its type matched the spec.
    out.push(o as ReadShape<R, O>);
  }
  return out;
}
