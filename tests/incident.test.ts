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

test("across systems: filters and most urgent first", async () => {
  const { incidentMatches, incidentOrder, incidentFilterOf } = await import("../src/lib/incident-core.ts");
  const R = (state: string, minutesLeft: number | null = null) => ({ required: state !== "Not required", due: null, state, minutesLeft }) as never;
  const I = (stage: string, report: never, o: { impact?: string; pii?: number; detected_at?: string } = {}) => ({ stage, impact: o.impact ?? "Moderate", pii: o.pii ?? 0, report, detected_at: o.detected_at ?? "2026-12-01T00:00:00Z" });
  const over = I("Analyzing", R("Overdue")), due = I("Detected", R("Due", 30)), due2 = I("Detected", R("Due", 10)), high = I("Contained", R("Reported on time"), { impact: "High" }),
    pii = I("Contained", R("Not required"), { pii: 1 }), quiet = I("Recovered", R("Not required")), closed = I("Closed", R("Overdue"));
  const xs = [over, due, high, pii, quiet, closed];
  const m = (f: Parameters<typeof incidentMatches>[1]) => xs.map((x) => incidentMatches(x, f));
  assert.deepEqual(m("attention"), [true, true, true, true, false, false]);
  assert.deepEqual(m("open"), [true, true, true, true, true, false]);
  assert.deepEqual(m("overdue"), [true, false, false, false, false, false], "a closed incident's report isn't counted overdue");
  assert.deepEqual(m("pii"), [false, false, false, true, false, false]);
  assert.deepEqual(m("closed"), [false, false, false, false, false, true]);
  assert.deepEqual(m("all"), [true, true, true, true, true, true]);
  assert.deepEqual([incidentFilterOf(null), incidentFilterOf("pii")], ["attention", "pii"]);
  const newer = I("Recovered", R("Not required"), { detected_at: "2026-12-05T00:00:00Z" });
  assert.deepEqual([closed, quiet, due, newer, over, due2].sort(incidentOrder), [over, due2, due, newer, quiet, closed]);
});
