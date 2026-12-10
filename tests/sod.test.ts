import { test } from "node:test";
import assert from "node:assert/strict";
import { closureNeedsValidation, editClosureNeedsValidation, downgradeNeedsIssm, DOWNGRADE_ROLES, closureScope, reviewActionProblem, closureDecisionProblem, isClosed } from "../src/lib/sod-core.ts";

test("which closures need a second person", () => {
  assert.equal(closureNeedsValidation("High", "high"), true);
  assert.equal(closureNeedsValidation("Very High", "high"), true);
  assert.equal(closureNeedsValidation("Moderate", "high"), false);
  assert.equal(closureNeedsValidation("Low", "all"), true);
  assert.equal(closureNeedsValidation("Very High", "off"), false);
  assert.equal(closureScope(undefined), "high");
  assert.equal(closureScope("all"), "all");
  assert.equal(closureScope("bogus"), "high");
  assert.equal(isClosed("Completed"), true);
  assert.equal(isClosed("Risk Accepted"), false);
});

test("review stages: no self-approval, one stage per person", () => {
  assert.match(reviewActionProblem({ enforced: true, userId: 1, submittedBy: 1, approvedBy: [] })!, /submitted this review/);
  assert.match(reviewActionProblem({ enforced: true, userId: 2, submittedBy: 1, approvedBy: [2] })!, /earlier stage/);
  assert.equal(reviewActionProblem({ enforced: true, userId: 3, submittedBy: 1, approvedBy: [2] }), null);
  assert.equal(reviewActionProblem({ enforced: false, userId: 1, submittedBy: 1, approvedBy: [1] }), null);
});

test("closure validation: not the requester, validator role required", () => {
  assert.match(closureDecisionProblem({ userId: 1, requestedBy: 1, hasValidatorRole: true })!, /requested this closure/);
  assert.match(closureDecisionProblem({ userId: 2, requestedBy: 1, hasValidatorRole: false })!, /ISSM or SCA/);
  assert.equal(closureDecisionProblem({ userId: 2, requestedBy: 1, hasValidatorRole: true }), null);
});

test("closing an item while lowering its severity still needs validation", () => {
  const edit = (beforeSeverity: string, severity: string, status = "Completed", beforeStatus = "Ongoing") => editClosureNeedsValidation({ beforeStatus, beforeSeverity, status, severity }, "high");
  assert.equal(edit("High", "Low"), true, "High lowered to Low in the same save");
  assert.equal(edit("Very High", "Moderate", "Closed"), true);
  assert.equal(edit("Low", "High"), true, "raised to High and closed");
  assert.equal(edit("Low", "Low"), false);
  assert.equal(edit("High", "Low", "Ongoing"), false, "not closing");
  assert.equal(edit("High", "High", "Completed", "Completed"), false, "already closed");
  assert.equal(editClosureNeedsValidation({ beforeStatus: null, beforeSeverity: null, status: "Completed", severity: "High" }, "high"), true, "a new item created closed");
  assert.equal(editClosureNeedsValidation({ beforeStatus: "Open", beforeSeverity: "High", status: "Completed", severity: "Low" }, "off"), false);
});

test("lowering the severity of an item in scope needs the ISSM or AO", () => {
  assert.deepEqual([...DOWNGRADE_ROLES], ["ISSM", "AO"]);
  assert.equal(downgradeNeedsIssm("High", "Low", "high"), true, "High lowered out of scope");
  assert.equal(downgradeNeedsIssm("Very High", "High", "high"), true, "lowered but still in scope");
  assert.equal(downgradeNeedsIssm("High", "High", "high"), false, "unchanged");
  assert.equal(downgradeNeedsIssm("High", "Very High", "high"), false, "raised");
  assert.equal(downgradeNeedsIssm("Moderate", "Low", "high"), false, "Moderate is not in the default scope");
  assert.equal(downgradeNeedsIssm("Moderate", "Low", "all"), true, "every item is in scope");
  assert.equal(downgradeNeedsIssm("High", "Low", "off"), false, "validation off");
  assert.equal(downgradeNeedsIssm(null, "Low", "high"), false, "a new item");
});
