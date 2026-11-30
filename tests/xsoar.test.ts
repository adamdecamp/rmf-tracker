// Cortex XSOAR /incidents/search responses, sanitized and hand-written in the shape of the Incident definition in
// Palo Alto's published server API specification (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromXsoarIncidents, xsoarPage, xsoarSearch } from "../src/lib/integ-xsoar-core.ts";

const inc = (id: string, status: number, severity: number, o: Record<string, unknown> = {}) => ({ id, name: `TEST incident ${id}`, type: "Phishing", category: "", status, severity, details: "TEST details.",
  created: "2026-11-20T10:00:00Z", occurred: "2026-11-20T09:55:00Z", modified: "2026-11-21T10:00:00Z", closed: "0001-01-01T00:00:00Z", sourceBrand: "TEST Brand", sourceInstance: "TEST_1", ...o });

test("Cortex XSOAR incidents: alerts with Palo Alto's severity and status values; zero dates ignored; unknown status kept for review", () => {
  const p = xsoarPage({ total: 7, data: [inc("1", 1, 4), inc("2", 0, 0.5), inc("3", 2, 3, { closed: "2026-11-22T00:00:00Z", closeReason: "Resolved", closeNotes: "TEST notes" }), inc("4", 3, 1), inc("5", 9, 2), inc("6", 1, 0), { name: "x" }] });
  assert.equal(p.total, 7);
  const b = fromXsoarIncidents(p.data, "xsoar");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity, o.statusOrig]), [
    ["xsoar:1", "alert", true, "critical", "active"], ["xsoar:2", "alert", true, "info", "pending"], ["xsoar:3", "alert", false, "high", "done"],
    ["xsoar:4", "alert", false, "low", "archive"], ["xsoar:5", "alert", null, "medium", "status 9"], ["xsoar:6", "alert", true, null, "active"]]);
  assert.equal(b.obs[0].firstSeen, "2026-11-20T09:55:00.000Z"); assert.equal(b.obs[0].observedAt, "2026-11-21T10:00:00.000Z", "the 0001-01-01 closed date is ignored");
  assert.match(b.obs[2].description, /Closed: Resolved \(TEST notes\)\./); assert.match(b.obs[0].description, /Type Phishing, from TEST Brand \(TEST_1\)\./);
  assert.ok(b.warnings.some((w) => /1 incident\(s\) without an id/.test(w)) && b.warnings.some((w) => /1 incident\(s\) with a status RAMP doesn't know/.test(w)));
  assert.deepEqual(xsoarSearch(2, 500), { filter: { query: "-category:job", page: 2, size: 500, sort: [{ field: "modified", asc: false }] } });
  assert.throws(() => xsoarPage([]), /Expecting a Cortex XSOAR incidents search response/);
});
