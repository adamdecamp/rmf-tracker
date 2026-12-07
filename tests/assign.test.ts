import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerProblem, poamState, controlNeed, findingState, FINDING_ATTENTION } from "../src/lib/assign-core.ts";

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
  assert.equal(poamState({ scheduled_completion: "2027-02-01", ms_overdue: 1 }, today), "Milestone overdue");
  assert.equal(poamState({ scheduled_completion: null, ms_overdue: 2 }, today), "Milestone overdue");
  assert.equal(poamState({ scheduled_completion: "2026-11-20", ms_overdue: 1 }, today), "Late", "a late item stays late");
});

test("what a control owner needs to do", () => {
  const c = { impl: "Implemented", assess: "Satisfied", last_assessed: "2026-06-01", assess_frequency_days: 365 };
  assert.equal(controlNeed(c, today), null);
  assert.equal(controlNeed({ ...c, impl: "Planned" }, today), "Not implemented");
  assert.equal(controlNeed({ ...c, last_assessed: "2025-06-01" }, today), "Assessment overdue");
  assert.equal(controlNeed({ ...c, last_assessed: null, assess: "Not Assessed" }, today), "Never assessed");
  assert.equal(controlNeed({ ...c, impl: "Not Applicable", last_assessed: null }, today), null);
});

test("owned security tool findings: due state, verification and exception expiry", () => {
  const t = "2026-11-28";
  const f = (o: Partial<{ status: string; due_date: string | null; exception_until: string | null }>) => findingState({ status: "Open", due_date: null, exception_until: null, ...o }, t);
  assert.equal(f({ due_date: "2026-11-01" }), "Late");
  assert.equal(f({ due_date: "2026-12-05" }), "Due soon");
  assert.equal(f({ due_date: "2027-03-01" }), "Open");
  assert.equal(f({}), "No date");
  assert.equal(f({ status: "Fixed - pending verification", due_date: "2026-01-01" }), "Verify", "a fixed finding waits for verification, not its due date");
  assert.equal(f({ status: "Exception", exception_until: "2026-11-20" }), "Exception expired");
  assert.equal(f({ status: "Exception", exception_until: "2026-12-10" }), "Exception expiring");
  assert.equal(f({ status: "Exception", exception_until: "2027-06-30" }), "Exception");
  assert.ok(FINDING_ATTENTION.has("Late") && FINDING_ATTENTION.has("Exception expiring") && !FINDING_ATTENTION.has("Verify"));
});
