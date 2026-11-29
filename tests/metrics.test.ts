import { test } from "node:test";
import assert from "node:assert/strict";
import { metrics, snapshotOf, delta, pct, csv, type SysFacts } from "../src/lib/metrics-core.ts";

const base: SysFacts = {
  impact: "Moderate", authorized: true, atoDays: 400, notAuthorized: false, hva: false, nss: false, cloud: false, fisma: true,
  assessedWithinYear: true, conmonStrategy: true, reviewsCurrent: true, scanned: true, scansCurrent: true, piaRequired: false, piaApproved: false, cpTestedWithinYear: true,
  cat1Open: 0, kevOverdue: 0, vulnOverdue: 0, poamOpen: 4, poamLate: 1, incidents12mo: 1, incidentsOpen: 0, incidentReportsOverdue: 0, icActive: 2, icCurrent: 2,
};
const s = (o: Partial<SysFacts>): SysFacts => ({ ...base, ...o });
const xs = [
  s({}),
  s({ impact: "High", hva: true, authorized: false, atoDays: -10, piaRequired: true, piaApproved: true, kevOverdue: 2, vulnOverdue: 3, cat1Open: 5, scansCurrent: false, icActive: 1, icCurrent: 0 }),
  s({ impact: null, authorized: false, atoDays: null, notAuthorized: true, scanned: false, scansCurrent: false, assessedWithinYear: false, cpTestedWithinYear: false, poamOpen: 0, poamLate: 0 }),
  s({ impact: "High", atoDays: 45, nss: true, cloud: true }),
];
const flat = (gs: ReturnType<typeof metrics>) => new Map(gs.flatMap((g) => g.metrics).map((m) => [m.key, m]));

test("rolling up", () => {
  const m = flat(metrics(xs));
  assert.equal(m.get("systems")!.value, 4);
  assert.deepEqual([m.get("authorized")!.value, m.get("authorized")!.of], [2, 4]);
  assert.deepEqual([m.get("authorized_high")!.value, m.get("authorized_high")!.of], [1, 2]);
  assert.deepEqual([m.get("authorized_hva")!.value, m.get("authorized_hva")!.of], [0, 1]);
  assert.equal(m.get("expiring90")!.value, 1);
  assert.equal(m.get("expired")!.value, 1);
  assert.equal(m.get("not_authorized")!.value, 1);
  assert.equal(m.get("uncategorized")!.value, 1);
  assert.deepEqual([m.get("scans_current")!.value, m.get("scans_current")!.of], [2, 3]);
  assert.equal(m.get("not_scanned")!.value, 1);
  assert.deepEqual([m.get("pia_approved")!.value, m.get("pia_approved")!.of], [1, 1]);
  assert.deepEqual([m.get("ic_current")!.value, m.get("ic_current")!.of], [6, 7]);
  assert.equal(m.get("kev_overdue")!.value, 2);
  assert.deepEqual([m.get("poam_late")!.value, m.get("poam_late")!.of], [3, 12]);
  assert.equal(pct(m.get("authorized")!), 50);
  assert.equal(pct(m.get("ic_current")!), 85.7);
});

test("comparing with a snapshot", () => {
  const before = snapshotOf(metrics(xs.slice(0, 3)));
  const m = flat(metrics(xs));
  assert.deepEqual(delta(m.get("authorized")!, before.authorized), { d: 16.7, unit: "pts", good: true });
  assert.deepEqual(delta(m.get("systems")!, before.systems), { d: 1, unit: "", good: null });
  assert.deepEqual(delta(m.get("kev_overdue")!, before.kev_overdue), { d: 0, unit: "", good: null });
  assert.equal(delta(m.get("systems")!, undefined), null);
  assert.equal(delta({ key: "x", label: "x", value: 0, of: 0 }, { value: 0, of: 0 }), null);
});

test("CSV", () => {
  const rows = csv(metrics(xs), "2026-11-28", snapshotOf(metrics(xs.slice(0, 3))));
  assert.deepEqual(rows[0], ["Group", "Metric", "Value", "Of", "Percent", "As of", "Change since snapshot"]);
  const auth = rows.find((r) => r[1] === "Current authorization (ATO, ATO with conditions or IATT)")!;
  assert.deepEqual(auth.slice(2), [2, 4, 50, "2026-11-28", "up 16.7 pts"]);
});
