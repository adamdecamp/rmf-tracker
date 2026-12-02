// Splunk SOAR /rest/container list responses, sanitized and hand-written in the shape of Splunk's documented query
// response and container fields (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSoarContainers, soarPage } from "../src/lib/integ-soar-core.ts";

const ctr = (id: number, o: Record<string, unknown>) => ({ id, name: `TEST container ${id}`, label: "incident", container_type: "case", sensitivity: "amber", tags: ["tag1", ""], artifact_count: 3,
  start_time: "2026-11-20T10:00:00.000000Z", open_time: "2026-11-20T10:05:00+00:00", source_data_identifier: `sdi-${id}`, ...o });

test("Splunk SOAR containers: alerts with SOAR's severity and status; custom values kept for review", () => {
  const p = soarPage({ count: 6, num_pages: 1, data: [ctr(1, { status: "new", severity: "high" }), ctr(2, { status: "Open", severity: "Medium" }), ctr(3, { status: "closed", severity: "low", close_time: "2026-11-25T00:00:00Z" }),
    ctr(4, { status: "Escalated", severity: "Critical-Custom" }), { name: "x" }] });
  assert.equal(p.count, 6);
  const b = fromSoarContainers(p.data, "soar");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity, o.reviewNeeded]), [["soar:1", "alert", true, "high", false], ["soar:2", "alert", true, "medium", false], ["soar:3", "alert", false, "low", false], ["soar:4", "alert", null, null, true]]);
  assert.equal(b.obs[0].firstSeen, "2026-11-20T10:00:00.000Z"); assert.equal(b.obs[2].lastSeen, "2026-11-25T00:00:00.000Z");
  assert.match(b.obs[0].description, /Case labelled incident, sensitivity amber\. 3 artifact\(s\) in SOAR\. Tags: tag1\./);
  for (const re of [/1 container\(s\) without an id/, /1 container\(s\) with a custom status/, /1 container\(s\) with a custom severity/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => soarPage([]), /Expecting a Splunk SOAR REST list response/);
});
