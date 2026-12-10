import { test } from "node:test";
import assert from "node:assert/strict";
import { riskOf, acceptanceState, acceptanceProblem, heatMap, reviewDue, LEVELS } from "../src/lib/risk-core.ts";
import { residualRisk } from "../src/lib/emass-core.ts";
import { riskLevel } from "../src/lib/rmf.ts";

test("SP 800-30 Table I-2, every cell", () => {
  // Rows: likelihood Very Low..Very High; columns: impact Very Low..Very High.
  const expected = [
    ["Very Low", "Very Low", "Very Low", "Low", "Low"],
    ["Very Low", "Low", "Low", "Low", "Moderate"],
    ["Very Low", "Low", "Moderate", "Moderate", "High"],
    ["Very Low", "Low", "Moderate", "High", "Very High"],
    ["Very Low", "Low", "Moderate", "High", "Very High"],
  ];
  LEVELS.forEach((l, li) => LEVELS.forEach((i, ii) => {
    assert.equal(riskOf(l, i), expected[li][ii], `${l} x ${i}`);
    assert.equal(residualRisk(l, i), expected[li][ii], `eMASS residual risk ${l} x ${i}`);
    assert.equal(riskLevel(l, i), expected[li][ii]);
  }));
  assert.equal(riskOf("x", "High"), "");
  assert.equal(residualRisk(null, "High"), "");
});

test("acceptance: rationale, expiry within a year, state", () => {
  const today = "2026-11-28";
  assert.match(acceptanceProblem({ rationale: "ok", expires: "2027-01-01", today })!, /rationale/);
  assert.match(acceptanceProblem({ rationale: "Compensating controls in place", expires: "", today })!, /expires/);
  assert.match(acceptanceProblem({ rationale: "Compensating controls in place", expires: "2026-11-28", today })!, /future/);
  assert.match(acceptanceProblem({ rationale: "Compensating controls in place", expires: "2027-12-01", today })!, /at most 365/);
  assert.equal(acceptanceProblem({ rationale: "Compensating controls in place", expires: "2027-06-01", today }), null);
  assert.equal(acceptanceState({ accepted_at: null, acceptance_expires: null }, today), "None");
  assert.equal(acceptanceState({ accepted_at: "2026-01-01", acceptance_expires: "2026-12-15" }, today), "Expiring");
  assert.equal(acceptanceState({ accepted_at: "2026-01-01", acceptance_expires: "2026-11-27" }, today), "Expired");
  assert.equal(acceptanceState({ accepted_at: "2026-01-01", acceptance_expires: "2027-06-01" }, today), "Accepted");
});

test("heat map and review cadence", () => {
  const g = heatMap([{ likelihood: "High", impact: "Very High" }, { likelihood: "High", impact: "Very High" }, { likelihood: "Low", impact: "Moderate" }, { likelihood: null, impact: "Low" }]);
  assert.equal(g[3][4], 2);
  assert.equal(g[1][2], 1);
  assert.equal(g.flat().reduce((a, b) => a + b, 0), 3);
  assert.equal(reviewDue({ risk: "High", reviewed_at: "2026-10-01", created_at: "2026-01-01" }), "2026-12-30");
  assert.equal(reviewDue({ risk: "Low", reviewed_at: null, created_at: "2026-01-01 10:00:00" }), "2027-01-01");
});

test("acceptance: an expiry that isn't a real date is refused, and one already stored reads as lapsed", () => {
  const today = "2026-11-28", why = "Compensating controls in place";
  for (const bad of ["2027-13-01", "2027-00-10", "2027-02-30"]) assert.match(acceptanceProblem({ rationale: why, expires: bad, today })!, /expires/, bad);
  assert.equal(acceptanceState({ accepted_at: "2026-01-01", acceptance_expires: "2027-13-01" }, today), "Expired", "not accepted for good");
});
