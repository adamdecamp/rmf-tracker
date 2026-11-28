import { test } from "node:test";
import assert from "node:assert/strict";
import { needsAo, deciderRoles, affectedControls, analysisProblem, decisionProblem, implementProblem, emergencyOverdue, nextStep, type Change } from "../src/lib/change-core.ts";

const c = (o: Partial<Change> = {}): Change => ({ status: "Analyzed", security_impact: "Moderate", analysis: "x".repeat(30), reauth_required: 0, emergency: 0, requested_by: 1, analyzed_by: 2, implemented_at: null, decided_at: null, ...o });

test("who decides", () => {
  assert.equal(needsAo(c()), false);
  assert.equal(needsAo(c({ security_impact: "High" })), true);
  assert.equal(needsAo(c({ reauth_required: 1 })), true);
  assert.deepEqual(deciderRoles(c()), ["ISSM", "SO"]);
  assert.deepEqual(deciderRoles(c({ security_impact: "High" })), ["AO", "AODR"]);
});

test("affected controls and analysis", () => {
  assert.deepEqual(affectedControls("CM-2, SC-7(4); ac-2\nnot a control, CM-2"), ["cm-2", "sc-7.4", "ac-2"]);
  assert.match(analysisProblem({ security_impact: "Not Analyzed", analysis: "long enough analysis text" })!, /security impact/);
  assert.match(analysisProblem({ security_impact: "Low", analysis: "short" })!, /impact analysis/);
  assert.equal(analysisProblem({ security_impact: "Low", analysis: "Adds a TLS listener; affects SC-8 and CM-7." }), null);
});

test("decisions: stage, role and separation of duties", () => {
  assert.match(decisionProblem(c({ status: "Proposed" }), 3, true, true)!, /analyzed change/);
  assert.match(decisionProblem(c(), 3, false, true)!, /ISSM or system owner/);
  assert.match(decisionProblem(c({ security_impact: "High" }), 3, false, true)!, /AO or AODR/);
  assert.match(decisionProblem(c(), 1, true, true)!, /requested this change/);
  assert.match(decisionProblem(c(), 2, true, true)!, /impact analysis/);
  assert.equal(decisionProblem(c(), 2, true, false), null, "separation of duties turned off");
  assert.equal(decisionProblem(c(), 3, true, true), null);
  assert.equal(decisionProblem(c({ status: "Implemented", emergency: 1 }), 3, true, true), null, "emergency change approved after the fact");
  assert.match(decisionProblem(c({ status: "Implemented" }), 3, true, true)!, /analyzed change/);
});

test("implementation and emergency changes", () => {
  assert.equal(implementProblem(c({ status: "Approved" })), null);
  assert.match(implementProblem(c())!, /approved change/);
  assert.equal(implementProblem(c({ status: "Proposed", emergency: 1 })), null);
  assert.equal(emergencyOverdue(c({ status: "Implemented", emergency: 1, implemented_at: "2026-11-20" }), "2026-11-28"), true);
  assert.equal(emergencyOverdue(c({ status: "Implemented", emergency: 1, implemented_at: "2026-11-25" }), "2026-11-28"), false);
  assert.equal(emergencyOverdue(c({ status: "Implemented", emergency: 1, implemented_at: "2026-11-01", decided_at: "2026-11-03" }), "2026-11-28"), false);
  assert.equal(nextStep(c({ status: "Implemented", emergency: 1 })), "Board approval after the fact");
  assert.equal(nextStep(c({ security_impact: "High" })), "AO decision");
});
