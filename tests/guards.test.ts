import { test } from "node:test";
import assert from "node:assert/strict";
import { isOneOf, isRecord, strField, errorMessage } from "../src/lib/guards-core.ts";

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
