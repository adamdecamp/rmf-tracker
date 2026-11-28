import { test } from "node:test";
import assert from "node:assert/strict";
import { poamAt, acceptedAt, validity, fingerprint, conditionList, DECISION_NAMES } from "../src/lib/decision-core.ts";

test("POA&M items open on the decision date", () => {
  const items = [
    { severity: "High", created_at: "2026-01-10 09:00:00", completed_at: null },
    { severity: "High", created_at: "2026-02-01 09:00:00", completed_at: "2026-03-01 10:00:00" },
    { severity: "Moderate", created_at: "2026-03-15 09:00:00", completed_at: "2026-06-01 10:00:00" },
    { severity: "Low", created_at: "2026-05-01 09:00:00", completed_at: null },
    { severity: "Very High", created_at: "2026-04-01 09:00:00", completed_at: "2026-04-01 17:00:00" },
  ];
  const p = poamAt(items, "2026-04-01");
  assert.equal(p.total, 2, "opened by the date and not completed on or before it");
  assert.deepEqual([p.by.High, p.by.Moderate, p.by.Low, p.by["Very High"]], [1, 1, 0, 0]);
});

test("acceptances in force, validity, names", () => {
  const r = [{ id: 1, accepted_at: "2026-01-05 10:00:00", acceptance_expires: "2026-12-31" }, { id: 2, accepted_at: "2026-05-01 10:00:00", acceptance_expires: "2027-04-30" }, { id: 3, accepted_at: "2025-01-01", acceptance_expires: "2025-12-31" }];
  assert.deepEqual(acceptedAt(r, "2026-04-01").map((x) => x.id), [1]);
  assert.deepEqual(validity("2029-11-26", "2026-11-28"), { state: "In force", days: 1094 });
  assert.equal(validity("2026-11-27", "2026-11-28").state, "Expired");
  assert.equal(validity(null, "2026-11-28").state, "No termination date");
  assert.equal(DECISION_NAMES["IATT"], "Interim Authorization to Test (IATT)");
});

test("fingerprint is stable and changes with the decision", () => {
  const d = { id: 1, system_id: 1, decision: "ATO with Conditions", risk_level: "Moderate", decision_date: "2026-11-27", termination_date: "2029-11-26", conditions: "1. Patch CAT I\r\n2. Monthly scans", rationale: "OK", decided_by: 4 };
  assert.equal(fingerprint(d), fingerprint({ ...d, conditions: "1. Patch CAT I\n2. Monthly scans\n" }));
  assert.notEqual(fingerprint(d), fingerprint({ ...d, termination_date: "2029-11-27" }));
  assert.equal(fingerprint(d).length, 64);
});

test("conditions become a list", () => {
  assert.deepEqual(conditionList("1. Remediate CAT I findings within 30 days.\n2. Provide monthly ConMon reports."), ["Remediate CAT I findings within 30 days.", "Provide monthly ConMon reports."]);
  assert.deepEqual(conditionList("- Close POA&M #4\n- Retest SC-8"), ["Close POA&M #4", "Retest SC-8"]);
  assert.deepEqual(conditionList("Single condition."), ["Single condition."]);
  assert.deepEqual(conditionList("  "), []);
});
