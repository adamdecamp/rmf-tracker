import { test } from "node:test";
import assert from "node:assert/strict";
import { isOneOf, isRecord, isObjectLike, strField, errorMessage, dig, asRecord, asArray, arrayOrNull, textOrNull, readItems } from "../src/lib/guards-core.ts";

test("isOneOf: members of the list, and nothing else", () => {
  const KINDS = ["Policy", "Procedure"] as const;
  assert.equal(isOneOf(KINDS, "Policy"), true);
  assert.equal(isOneOf(KINDS, "policy"), false);
  assert.equal(isOneOf(KINDS, ""), false);
  assert.equal(isOneOf(KINDS, null), false);
  assert.equal(isOneOf(KINDS, undefined), false);
  const v: string = "Procedure";
  if (isOneOf(KINDS, v)) { const k: (typeof KINDS)[number] = v; assert.equal(k, "Procedure"); }
});

test("isRecord: plain objects only; strField: string fields only", () => {
  assert.equal(isRecord({}), true);
  for (const v of [null, undefined, [], "x", 1, true]) assert.equal(isRecord(v), false);
  assert.equal(strField({ a: "x" }, "a"), "x");
  assert.equal(strField({ a: "" }, "a"), "");
  assert.equal(strField({ a: 1 }, "a"), undefined);
  assert.equal(strField({ a: null }, "a"), undefined);
  assert.equal(strField(["x"], "0"), undefined);
  assert.equal(strField(null, "a"), undefined);
});

test("errorMessage: an Error's message, or the thrown value as text", () => {
  assert.equal(errorMessage(new Error("Row 2 is bad.")), "Row 2 is bad.");
  assert.equal(errorMessage(new TypeError("x")), "x");
  assert.equal(errorMessage("plain"), "plain");
  assert.equal(errorMessage(undefined), "undefined");
});

test("dig reads a path like an optional chain", () => {
  const x = { a: { b: [{ c: "deep" }], n: null }, s: "abc" };
  assert.equal(dig(x, "a", "b", 0, "c"), "deep");
  assert.equal(dig(x, "a", "n", "c"), undefined);
  assert.equal(dig(x, "a", "missing", "c"), undefined);
  assert.equal(dig(x, "s", "length"), 3);
  assert.equal(dig(null, "a"), undefined);
  assert.equal(dig(undefined), undefined);
  assert.equal(dig(x), x);
});

test("asRecord, asArray, arrayOrNull, isObjectLike and textOrNull mirror the expressions they replace", () => {
  const o = { a: 1 }, arr = [1];
  assert.equal(asRecord(o), o);
  assert.equal(asRecord(arr), arr);
  for (const v of [null, undefined, "x", 3]) assert.deepEqual(asRecord(v), {});
  assert.equal(asArray(arr), arr);
  for (const v of [null, undefined, "x", {}]) assert.deepEqual(asArray(v), []);
  assert.equal(arrayOrNull(arr), arr);
  assert.equal(arrayOrNull({ length: 1 }), null);
  assert.equal(isObjectLike([]), true);
  assert.equal(isObjectLike(null), false);
  assert.equal(textOrNull(""), "");
  assert.equal(textOrNull(5), "5");
  assert.equal(textOrNull(null), null);
  assert.equal(textOrNull(undefined), null);
});

test("readItems: keeps items whose required fields check, copies only well-typed optional fields", () => {
  const got = readItems(
    [{ id: 1, name: "a", extra: true }, { id: "2", name: "b" }, null, [1], { id: 3, name: 7, note: null }, { id: Number.NaN }, { id: 4, flag: false, n: null }],
    { id: "number" }, { name: "string", note: "string|null", flag: "boolean", n: "number|null" });
  assert.deepEqual(got, [{ id: 1, name: "a" }, { id: 3, note: null }, { id: 4, flag: false, n: null }]);
  assert.deepEqual(readItems([{}, 5], {}, { a: "string" }), [{}]);
});
