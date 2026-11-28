import { test } from "node:test";
import assert from "node:assert/strict";
import { monthBounds, monthsBack, monthLabel, trend, concerns, MONTH_RE, type Posture } from "../src/lib/conmon-core.ts";

const base: Posture = { atoStatus: "ATO", atoDays: 400, controls: 300, assessPct: 80, overdueAssessments: 0, poamOpen: 10, poamHigh: 2, poamLate: 0, poamOver180: 0, cat1: 0, cat2: 5, cat3: 9, vulnOverdue: 0, scanHosts: 20, credentialedPct: 100, staleHosts: 0, reviewsOverdue: 0 };

test("months", () => {
  assert.deepEqual(monthBounds("2026-11"), { start: "2026-11-01", end: "2026-12-01" });
  assert.deepEqual(monthBounds("2026-12"), { start: "2026-12-01", end: "2027-01-01" });
  assert.deepEqual(monthsBack("2026-02", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.equal(monthLabel("2026-11"), "November 2026");
  assert.ok(MONTH_RE.test("2026-09") && !MONTH_RE.test("2026-13") && !MONTH_RE.test("2026-9"));
});

test("trend direction and whether it is good", () => {
  assert.deepEqual(trend(base, { ...base, poamOpen: 7 }, "poamOpen"), { dir: "down", good: true, delta: -3 });
  assert.deepEqual(trend(base, { ...base, assessPct: 85 }, "assessPct"), { dir: "up", good: true, delta: 5 });
  assert.deepEqual(trend(base, { ...base, cat1: 2 }, "cat1"), { dir: "up", good: false, delta: 2 });
  assert.equal(trend(null, base, "cat1").dir, "new");
  assert.equal(trend(base, base, "cat1").dir, "same");
});

test("concerns for the AO", () => {
  assert.deepEqual(concerns(base), []);
  const c = concerns({ ...base, atoDays: 60, cat1: 1, vulnOverdue: 3, staleHosts: 2, credentialedPct: 70, poamOver180: 1 });
  assert.deepEqual(c.map((x) => x.level), ["red", "red", "red", "amber", "amber", "amber"]);
  assert.equal(c[0].text, "Authorization expires in 60 days");
  assert.equal(c[1].text, "3 vulnerabilities past remediation date");
  assert.match(concerns({ ...base, scanHosts: 0 })[0].text, /No current vulnerability scan/);
});
