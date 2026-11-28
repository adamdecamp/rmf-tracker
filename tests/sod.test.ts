import { test } from "node:test";
import assert from "node:assert/strict";
import { closureNeedsValidation, closureScope, reviewActionProblem, closureDecisionProblem, isClosed } from "../src/lib/sod-core.ts";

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
