import { test } from "node:test";
import assert from "node:assert/strict";
import { packageStanding, ASSESS_TYPES, isFormal } from "../src/lib/profile-assess-core.ts";

test("the package never claims more than the assessment is", () => {
  const internal = ASSESS_TYPES.find((t) => !isFormal(t))!, formal = ASSESS_TYPES.find((t) => isFormal(t))!;
  const open = packageStanding({ status: "In progress", type: internal, formal_ref: "", completed_at: null, completer: null });
  assert.match(open[0], /NOT FINAL/); assert.match(open[1], /not an audit opinion, attestation, certification or authorization/);
  const done = packageStanding({ status: "Completed", type: formal, formal_ref: "", completed_at: "2026-11-30 01:00:00", completer: "Pat" });
  assert.match(done[0], /^Completed 2026-11-30 by Pat; the results are read-only/);
  assert.match(done[1], /no report or certificate reference recorded.*issuing body's document/);
  assert.match(packageStanding({ status: "Completed", type: formal, formal_ref: "RPT-1", completed_at: null, completer: null })[1], /reference RPT-1/);
  assert.match(done[2], /assessor's decision/);
});
