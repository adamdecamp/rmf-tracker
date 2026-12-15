import { test } from "node:test";
import assert from "node:assert/strict";
import { isOneOf } from "../src/lib/guards-core.ts";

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
