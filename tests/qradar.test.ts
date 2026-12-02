import { test } from "node:test";
import assert from "node:assert/strict";
import { fromQRadarOffenses, qradarSeverity, qradarOffenses, qradarSince, noLookups } from "../src/lib/integ-qradar-core.ts";

const off = (o: Record<string, unknown>) => ({ id: 101, description: "TEST Excessive Firewall Denies\n", offense_type: 0, offense_source: "10.0.0.5", magnitude: 6, severity: 8, credibility: 3, relevance: 5,
  status: "OPEN", start_time: 1764460800000, last_updated_time: 1764464400000, event_count: 42, categories: ["Firewall Deny"], source_address_ids: [7], local_destination_address_ids: [9], ...o });

test("QRadar offenses: documented fields, ms times, status, looked-up addresses and type names; severity bands stated", () => {
  const lk = noLookups(); lk.sources.set(7, "203.0.113.4"); lk.destinations.set(9, "10.0.0.5"); lk.types.set(0, "Source IP"); lk.closing.set(2, "False-Positive, Tuned");
  const b = fromQRadarOffenses([off({}), off({ id: 102, status: "CLOSED", closing_reason_id: 2, severity: 3 }), off({ id: 103, status: "HIDDEN", severity: 1 }), { description: "no id" }], "TEST", lk);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity]), [["offense:101", true, "high"], ["offense:102", false, "low"], ["offense:103", null, "info"]]);
  const o = b.obs[0];
  assert.equal(o.title, "Offense 101: TEST Excessive Firewall Denies"); assert.equal(o.assetRef, "10.0.0.5", "the local destination is the asset");
  assert.equal(o.firstSeen, "2025-11-30T00:00:00.000Z"); assert.equal(o.lastSeen, "2025-11-30T01:00:00.000Z");
  assert.match(o.description, /Offense type: Source IP \(10\.0\.0\.5\)/); assert.match(o.description, /Sources: 203\.0\.113\.4/);
  assert.match(b.obs[1].statusOrig!, /CLOSED, False-Positive, Tuned/);
  assert.ok(b.warnings.some((w) => /without an id/.test(w)) && b.warnings.some((w) => /8 to 10 high/.test(w)));
  // A saved list has only address IDs.
  const saved = fromQRadarOffenses([off({})], "TEST");
  assert.equal(saved.obs[0].assetRef, null); assert.ok(saved.warnings.some((w) => /only by QRadar ID/.test(w)));
  assert.deepEqual([qradarSeverity(10), qradarSeverity(5), qradarSeverity(0), qradarSeverity("x")], ["high", "medium", null, null]);
  assert.throws(() => qradarOffenses({ nope: 1 }), /JSON array of offenses/);
  assert.equal(qradarSince(1000.7, false), "last_updated_time > 1000 and status != CLOSED"); assert.equal(qradarSince(5, true), "last_updated_time > 5");
});
