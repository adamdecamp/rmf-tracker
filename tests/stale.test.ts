import { test } from "node:test";
import assert from "node:assert/strict";
import { staleProblem } from "../src/lib/stale-core.ts";

test("a save is refused only when the record changed after the form was opened", () => {
  assert.equal(staleProblem("2026-11-29 10:00:00", "2026-11-29 10:00:00", "This POA&M item"), null, "unchanged");
  assert.equal(staleProblem("", "2026-11-29 10:00:00", "x"), null, "a form that sent nothing (new record, older page)");
  assert.equal(staleProblem("2026-11-29 10:00:00", null, "x"), null, "a record with no timestamp");
  const p = staleProblem("2026-11-29 10:00:00", "2026-11-29 10:05:12", "This POA&M item")!;
  assert.match(p, /^This POA&M item was changed by someone else/);
  assert.match(p, /2026-11-29 10:05 UTC/);
  assert.match(p, /Nothing was saved/);
});
