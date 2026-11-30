import { test } from "node:test";
import assert from "node:assert/strict";
import { applicabilityProblem, applicabilityState, applicabilityReminders } from "../src/lib/applicability-core.ts";
import { libEvidenceReminders } from "../src/lib/lib-evidence-core.ts";

test("applicability: a decision needs its rationale (unless under review); review dates are checked", () => {
  const base = { rationale: "", review_by: null, today: "2026-11-30" };
  assert.match(applicabilityProblem({ ...base, decision: "Applies" })!, /needs its rationale/);
  assert.equal(applicabilityProblem({ ...base, decision: "Under review" }), null);
  assert.match(applicabilityProblem({ ...base, decision: "Maybe" })!, /Choose/);
  assert.match(applicabilityProblem({ ...base, decision: "Applies", rationale: "Contract 123", review_by: "2026-01-01" })!, /in the past/);
  assert.equal(applicabilityProblem({ ...base, decision: "Does not apply", rationale: "No card data", review_by: "2027-11-30" }), null);
});

test("applicability state and reminders", () => {
  const t = "2026-11-30";
  assert.equal(applicabilityState({ decision: "Applies", review_by: null, assessments: 0 }, t).label, "No assessment yet");
  assert.equal(applicabilityState({ decision: "Applies", review_by: null, assessments: 2 }, t).label, "Assessed");
  assert.equal(applicabilityState({ decision: "Under review", review_by: null, assessments: 0 }, t).label, "Undecided");
  assert.equal(applicabilityState({ decision: "Does not apply", review_by: "2026-11-01", assessments: 0 }, t).label, "Review overdue");
  const r = applicabilityReminders([
    { family: "pci-dss", title: "PCI DSS", system_id: 2, system: "Shop", decision: "Applies", review_by: "2026-11-01", assessments: 0 },
    { family: "iso-27001", title: "ISO 27001", system_id: null, system: null, decision: "Applies", review_by: "2027-01-01", assessments: 0 },
  ], t);
  assert.equal(r.length, 1); assert.deepEqual(r[0].roles, ["ISSM", "SO"]); assert.equal(r[0].urgency, "Overdue"); assert.match(r[0].title, /PCI DSS \(applies\) was due for review 2026-11-01/);
});

test("library evidence reminders: expired and expiring, to the owner; replaced evidence and unaccepted evidence left out", () => {
  const e = (o: Partial<Parameters<typeof libEvidenceReminders>[0][number]>) => ({ id: 1, control_id: 1, control_ref: "ORG-1", owner_id: 9, kind: "Access review", title: "Q3 review", system_id: null, system: null, valid_until: "2026-12-10", review: "Accepted", ...o });
  const t = "2026-11-30";
  const r = libEvidenceReminders([
    e({ id: 1 }),                                                   // expires in 10 days
    e({ id: 2, control_id: 2, valid_until: "2026-11-01", system_id: 3, system: "Sys", owner_id: null }), // expired, no owner
    e({ id: 3, control_id: 3, valid_until: "2026-11-01" }), e({ id: 4, control_id: 3, valid_until: "2027-11-01" }), // replaced by a newer one
    e({ id: 5, control_id: 4, valid_until: "2026-11-01", review: "Awaiting review" }),
    e({ id: 6, control_id: 5, valid_until: "2027-06-01" }),           // not due
  ], t);
  assert.deepEqual(r.map((x) => [x.path, x.urgency]), [["/control-library/1", "Due soon"], ["/control-library/2", "Overdue"]]);
  assert.deepEqual(r[0].users, [9]); assert.deepEqual(r[0].roles, ["ADMIN"]); assert.equal(r[0].system_id, 0);
  assert.equal(r[1].users, undefined); assert.deepEqual(r[1].roles, ["ISSM", "ISSO"]); assert.match(r[1].title, /expired 2026-11-01/);
});

import { matrixCsvRows } from "../src/lib/lib-evidence-core.ts";

test("coverage matrix CSV: one row per control, awaiting review marked as not coverage, editions' coverage last", () => {
  const rows = matrixCsvRows([{ id: 1, ref: "ORG-1", title: "One" }, { id: 2, ref: "ORG-2", title: "Two" }], [{ id: 9, title: "ISO 27001", edition: "2022" }],
    (c) => (c === 1 ? { full: 1, partial: 0, supporting: 0, awaiting: 2 } : null), () => ({ full: 1, partial: 0, total: 93 }));
  assert.deepEqual(rows, [
    ["Control ID", "Control Title", "ISO 27001 2022"],
    ["ORG-1", "One", "1 full; 2 awaiting review (not coverage)"],
    ["ORG-2", "Two", ""],
    ["Edition coverage", "", "1 full and 0 partial of 93 requirements"],
  ]);
});
