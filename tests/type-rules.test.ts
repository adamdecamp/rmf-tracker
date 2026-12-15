import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { checkTypeRules } from "./type-rules.ts";

test("the type-rules check finds a floating promise, a misused async callback and a non-exhaustive switch, and nothing in the good forms", () => {
  const found = checkTypeRules(path.join(import.meta.dirname, "fixtures", "type-rules"));
  assert.deepEqual(found.map((f) => `${f.line} ${f.rule}`), ["6 floating-promise", "7 misused-promise", "8 non-exhaustive"]);
});
