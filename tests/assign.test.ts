import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerProblem, poamState, controlNeed } from "../src/lib/assign-core.ts";

const today = "2026-11-28";

test("who can own work", () => {
  assert.equal(ownerProblem({ exists: true, active: true, roles: ["ISSO"] }), null);
  assert.match(ownerProblem({ exists: true, active: true, roles: ["VIEW"] })!, /other than read-only/);
  assert.match(ownerProblem({ exists: true, active: true, roles: [] })!, /other than read-only/);
  assert.match(ownerProblem({ exists: true, active: false, roles: ["ISSO"] })!, /disabled/);
  assert.match(ownerProblem({ exists: false, active: false, roles: [] })!, /Choose/);
});

test("POA&M states", () => {
  assert.equal(poamState({ scheduled_completion: "2026-11-20" }, today), "Late");
  assert.equal(poamState({ scheduled_completion: "2026-12-05" }, today), "Due soon");
  assert.equal(poamState({ scheduled_completion: "2027-02-01" }, today), "Open");
  assert.equal(poamState({ scheduled_completion: null }, today), "No date");
});

test("what a control owner needs to do", () => {
  const c = { impl: "Implemented", assess: "Satisfied", last_assessed: "2026-06-01", assess_frequency_days: 365 };
  assert.equal(controlNeed(c, today), null);
  assert.equal(controlNeed({ ...c, impl: "Planned" }, today), "Not implemented");
  assert.equal(controlNeed({ ...c, last_assessed: "2025-06-01" }, today), "Assessment overdue");
  assert.equal(controlNeed({ ...c, last_assessed: null, assess: "Not Assessed" }, today), "Never assessed");
  assert.equal(controlNeed({ ...c, impl: "Not Applicable", last_assessed: null }, today), null);
});
