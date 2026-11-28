import { test } from "node:test";
import assert from "node:assert/strict";
import { reportStatus, closeProblem, parseHours, catName, DEFAULT_REPORT_HOURS } from "../src/lib/incident-core.ts";

const now = Date.parse("2026-11-28T12:00:00Z");
const h = DEFAULT_REPORT_HOURS;

test("reporting deadlines by category and PII", () => {
  const i = { category: 1, pii: 0, detected_at: "2026-11-28 11:30:00", reported_at: null };
  assert.deepEqual(reportStatus(i, h, now), { required: true, due: "2026-11-28T12:30:00.000Z", state: "Due", minutesLeft: 30 });
  assert.equal(reportStatus({ ...i, detected_at: "2026-11-28T10:00:00Z" }, h, now).state, "Overdue");
  assert.equal(reportStatus({ ...i, reported_at: "2026-11-28T12:10:00Z" }, h, now).state, "Reported on time");
  assert.equal(reportStatus({ ...i, reported_at: "2026-11-28T12:31:00Z" }, h, now).state, "Reported late");
  assert.equal(reportStatus({ ...i, category: 6 }, h, now).due, "2026-11-29T11:30:00.000Z");
  assert.equal(reportStatus({ ...i, category: 9 }, h, now).state, "Not required");
  assert.equal(reportStatus({ ...i, category: 9, pii: 1 }, h, now).due, "2026-11-28T12:30:00.000Z", "PII is reported within an hour even if the category needs no report");
  assert.equal(reportStatus({ ...i, category: 6, pii: 1 }, h, now).due, "2026-11-28T12:30:00.000Z");
});

test("configured hours, names, closing", () => {
  const c = parseHours('{"3": 8, "1": 999, "x": 2}');
  assert.equal(c[3], 8);
  assert.equal(c[1], 1, "out-of-range values keep the default");
  assert.equal(parseHours("not json")[7], 1);
  assert.equal(catName(7), "CAT 7 — Malicious logic");
  const r = reportStatus({ category: 1, pii: 0, detected_at: "2026-11-28T11:30:00Z", reported_at: null }, h, now);
  assert.match(closeProblem({ root_cause: "", lessons: "x" }, r)!, /root cause/);
  assert.match(closeProblem({ root_cause: "x", lessons: " " }, r)!, /lessons/);
  assert.match(closeProblem({ root_cause: "x", lessons: "y" }, r)!, /external report/);
  assert.equal(closeProblem({ root_cause: "x", lessons: "y" }, { ...r, state: "Reported late" }), null);
});
