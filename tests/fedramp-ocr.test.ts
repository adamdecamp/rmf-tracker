// FedRAMP Ongoing Certification Report: periods, what is drawn from RAMP, and the accepted vulnerability summary.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOcr, nextOcrPeriod, nextOcrDue, plusMonths, ocrProblem, acceptedSummary, type OcrInput } from "../src/lib/fedramp-ocr-core.ts";

test("periods: 3 months after the last; month ends kept in range; the next report due 3 months after the last period", () => {
  assert.deepEqual(nextOcrPeriod("2026-11-30", "2026-12-15"), { from: "2026-12-01", to: "2027-02-28" });
  assert.deepEqual(nextOcrPeriod(null, "2026-12-01"), { from: "2026-09-02", to: "2026-12-01" });
  assert.equal(plusMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(plusMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(nextOcrDue("2026-11-30"), "2027-02-28");
  assert.equal(nextOcrDue(null), null);
  assert.match(ocrProblem("2026-12-01", "2026-11-01")!, /ends before/);
});

test("accepted vulnerabilities: a count by severity, no detail", () => {
  assert.equal(acceptedSummary([]), "No accepted vulnerabilities.");
  assert.equal(acceptedSummary([{ severity: "Low" }, { severity: "High" }, { severity: "Low" }]), "3 accepted vulnerabilities (1 High, 2 Low). Full records are reported per VER-RPT-AVI.");
});

const base: OcrInput = {
  cpoUri: "https://e/x", from: "2026-09-01", to: "2026-11-30",
  entries: { dataChanges: ["New SSO option", " "], recommendations: ["Enable MFA"], agencies: ["Agency A"], acceptedSummary: "", feedbackSummary: "Asked about MFA." },
  changes: [
    { id: 1, title: "Region", type: "Transformative", plannedStart: "2026-10-01", implementedAt: "2026-10-20 10:00:00", status: "Implemented" },
    { id: 2, title: "Next", type: "Adaptive", plannedStart: "2027-01-15", implementedAt: null, status: "Approved" },
    { id: 3, title: "Too far", type: "Adaptive", plannedStart: "2027-06-01", implementedAt: null, status: "Approved" },
    { id: 4, title: "Routine", type: "Routine recurring", plannedStart: null, implementedAt: "2026-10-01 00:00:00", status: "Implemented" },
    { id: 5, title: "Dropped", type: "Adaptive", plannedStart: "2027-01-10", implementedAt: null, status: "Rejected" },
    { id: 6, title: "Upcoming big", type: "Transformative", plannedStart: "2026-11-20", implementedAt: null, status: "Approved" },
  ],
  incidents: [
    { id: 7, title: "In period", occurredAt: "2026-11-01 10:00:00", resolvedAt: "2026-11-02T08:00:00.000Z", lessons: "Rate limits\n\nAlerting" },
    { id: 8, title: "Still open from before", occurredAt: "2026-08-20 10:00:00", resolvedAt: null, lessons: "" },
    { id: 9, title: "Resolved before", occurredAt: "2026-07-01 10:00:00", resolvedAt: "2026-07-05 10:00:00", lessons: "" },
  ],
  accepted: [{ severity: "Moderate" }],
};

test("drawn from RAMP: notified changes finished in the period, planned ones within 3 months, transformative ones, and incidents open in the period", () => {
  const x = buildOcr(base);
  assert.deepEqual(x.reportPeriod, { from: "2026-09-01", to: "2026-11-30" });
  assert.deepEqual(x.certificationDataChanges, ["Transformative change #1: Region (finished 2026-10-20)", "New SSO option"]);
  assert.deepEqual(x.plannedCertificationDataChanges, { planningHorizonThrough: "2027-02-28", changes: ["Adaptive change #2: Next (planned to start 2027-01-15)"] });
  assert.deepEqual(x.transformativeChanges, ["#1: Region (finished 2026-10-20)", "#6: Upcoming big (planned to start 2026-11-20)"]);
  assert.equal(x.acceptedVulnerabilities, "1 accepted vulnerability (1 Moderate). Full records are reported per VER-RPT-AVI.");
  assert.deepEqual(x.reportableIncidents.incidents.map((i) => i.summary), ["INC-7: In period", "INC-8: Still open from before"]);
  assert.deepEqual(x.reportableIncidents.incidents[0].incidentLessonsLearned, ["Rate limits", "Alerting"]);
  assert.equal(buildOcr({ ...base, entries: { ...base.entries, acceptedSummary: "Our own words." } }).acceptedVulnerabilities, "Our own words.");
  assert.deepEqual(buildOcr({ ...base, incidents: [] }).reportableIncidents, { incidents: [] }, "an empty list attests none occurred");
});
