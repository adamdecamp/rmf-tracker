// Symantec DLP incident list rows, sanitized and hand-written with the column names in Broadcom's 16.1 Incident Lists
// swagger (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSymantecDlp, symdlpIncidents, symdlpQuery, symdlpDate } from "../src/lib/integ-symdlp-core.ts";

test("Symantec DLP: statuses mapped, dismissed / custom / hidden for review, severityId, endpoint computers as assets", () => {
  const rows = symdlpIncidents({ incidents: [
    { incidentId: 2147525034, creationDate: "2026-11-30T10:00:00", detectionDate: "2026-11-30T09:59:58.120", policyName: "PII", severityId: 1, incidentStatusName: "incident.status.New", messageSource: "ENDPOINT", endpointMachineName: "WS01.example.test", endpointMachineIpAddress: "192.0.2.10", matchCount: 4 },
    { incidentId: 2, creationDate: "2026-11-30T10:01:00", policyName: "PCI", severityId: 2, incidentStatusName: "Resolved", messageSource: "NETWORK", messageSubject: "Quarterly", networkSenderIdentifier: "a@example.test" },
    { incidentId: 3, creationDate: "2026-11-30T10:02:00", severityId: 3, incidentStatusName: "Dismissed" },
    { incidentId: 4, creationDate: "2026-11-30T10:03:00", severityId: 4, incidentStatusName: "Legal hold" },
    { incidentId: 5, creationDate: "2026-11-30T10:04:00", severityId: 1, incidentStatusName: "Escalated", isHidden: true },
  ] });
  const b = fromSymantecDlp(rows, "sd");
  assert.deepEqual(b.assets.map((a) => [a.ref, a.hostname, a.fqdn, a.ip]), [["symdlp:ws01.example.test", "ws01", "ws01.example.test", "192.0.2.10"]]);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.reviewNeeded, o.severity, o.assetRef]), [["incident:2147525034", true, false, "high", "symdlp:ws01.example.test"], ["incident:2", false, false, "medium", null], ["incident:3", null, true, "low", null], ["incident:4", null, true, "info", null], ["incident:5", null, true, "high", null]]);
  assert.equal(b.obs[0].detectedAt, "2026-11-30T09:59:58.120Z"); assert.equal(b.obs[0].title, "DLP incident: PII (ENDPOINT)");
  for (const re of [/1 dismissed/, /1 hidden/, /Legal hold/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  const q = symdlpQuery("2026-11-30T10:00:00", 1000);
  assert.deepEqual(q.filter, { filterType: "localDateTime", operandOne: { name: "creationDate" }, operator: "GTE", operandTwoValues: ["2026-11-30T10:00:00"] });
  assert.deepEqual(q.orderBy[0], { field: { name: "creationDate" }, order: "ASC" }); assert.ok(q.select.some((x) => x.name === "severityId"));
  assert.equal(symdlpDate(Date.UTC(2026, 10, 30, 1, 2, 3)), "2026-11-30T01:02:03");
  assert.throws(() => symdlpIncidents([]), /Expecting a Symantec DLP incident list response/);
});
