// Forcepoint DLP Get Incidents responses, sanitized and hand-written in the shape of the response example and output
// tables in Forcepoint's DLP REST API Guide (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromForcepoint, fpIncidents, fpDate, fpParse, fpWindows } from "../src/lib/integ-forcepoint-core.ts";

test("Forcepoint DLP: statuses mapped, false positive / custom / ignored for review, severity, dates in the guide's format", () => {
  const p = fpIncidents({ incidents: [
    { id: 1, severity: "HIGH", action: "BLOCKED", status: "NEW", channel: "ENDPOINT_REMOVABLE_MEDIA", policies: "PII", incident_time: "19/10/2026 10:12:02", event_time: "19/10/2026 10:11:00", file_name: "a.txt - 1 KB", ignored_incidents: false },
    { id: 2, severity: "MEDIUM", status: "Closed", channel: "EMAIL", policies: "Credit Cards; PCI", destination: "x@example.test" },
    { id: 3, severity: "LOW", status: "FALSE_POSITIVE" },
    { id: 4, severity: "HIGH", status: "Legal review" },
    { id: 5, severity: "HIGH", status: "IN_PROCESS", ignored_incidents: true },
  ], total_count: 5, total_returned: 5 });
  assert.equal(p.total, 5);
  const b = fromForcepoint(p.incidents, "INCIDENTS", "fp");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.reviewNeeded, o.severity]), [["incident:1", true, false, "high"], ["incident:2", false, false, "medium"], ["incident:3", null, true, "low"], ["incident:4", null, true, "high"], ["incident:5", null, true, "high"]]);
  assert.equal(b.obs[0].detectedAt, "2026-10-19T10:12:02.000Z"); assert.equal(b.obs[0].firstSeen, "2026-10-19T10:11:00.000Z");
  assert.equal(b.obs[0].title, "DLP incident: PII (ENDPOINT_REMOVABLE_MEDIA)");
  for (const re of [/1 incident\(s\) marked false positive/, /1 incident\(s\) Forcepoint marks ignored/, /Legal review/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.equal(fromForcepoint([{ id: 9, status: "NEW", file_path: "\\\\fs\\share\\x.xlsx" }], "DISCOVERY", "fp").obs[0].sourceId, "discovery:9");
  assert.equal(fpDate(Date.UTC(2026, 0, 2, 3, 4, 5)), "02/01/2026 03:04:05"); assert.equal(fpParse("31/12/2026 23:59:58"), "2026-12-31T23:59:58.000Z"); assert.equal(fpParse("2026-12-31"), null);
  assert.deepEqual(fpWindows(0, 250, 100), [[0, 100], [100, 200], [200, 250]]);
  assert.throws(() => fpIncidents({ value: [] }), /Expecting a Forcepoint DLP Get Incidents response/);
});
