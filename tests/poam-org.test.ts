import { test } from "node:test";
import assert from "node:assert/strict";
import { readFilter, applyFilter, summarize, bySystem, csvRow, late, DEFAULT_FILTER, CSV_HEAD, type Item } from "../src/lib/poam-org-core.ts";

const today = "2026-11-28";
let n = 0;
const it = (o: Partial<Item> = {}): Item => ({ id: ++n, system_id: 1, system: "Demo Mission Application", acronym: "DMA", control: "AC-2", weakness: "Weakness", severity: "Moderate", status: "Open", source: "Assessment",
  poc: "ISSO", scheduled_completion: "2027-01-15", created_at: "2026-10-01 00:00:00", completed_at: null, milestones: 1, milestones_done: 0, ...o });

const items = [
  it({ weakness: "Late high", severity: "High", scheduled_completion: "2026-11-01", created_at: "2025-06-01 00:00:00" }),
  it({ weakness: "Soon", scheduled_completion: "2026-12-10", source: "ACAS / Nessus", milestones: 0 }),
  it({ weakness: "Accepted", status: "Risk Accepted", severity: "Low" }),
  it({ weakness: "Done", status: "Completed", completed_at: "2026-11-20 00:00:00" }),
  it({ weakness: "Other system", system_id: 2, system: "Enterprise Common Services", acronym: "ECS", severity: "Very High", scheduled_completion: "2027-03-01", poc: "J. Smith" }),
];

test("reading filters", () => {
  assert.deepEqual(readFilter({}), DEFAULT_FILTER);
  const f = readFilter({ status: "all", sev: "High", due: "30", overdue: "1", sort: "age", system: "2", q: " smith ", source: "STIG" });
  assert.deepEqual([f.status, f.minSeverity, f.dueWithin, f.overdue, f.sort, f.system, f.q, f.source], ["all", "High", 30, true, "age", 2, "smith", "STIG"]);
  assert.equal(readFilter({ status: "drop table", sev: "Huge", due: "7" }).status, "open");
  assert.equal(readFilter({ due: "7" }).dueWithin, null);
});

test("filtering and sorting", () => {
  const names = (f: Partial<typeof DEFAULT_FILTER>) => applyFilter(items, { ...DEFAULT_FILTER, ...f }, today).map((i) => i.weakness);
  assert.deepEqual(names({}), ["Late high", "Soon", "Other system"]);
  assert.deepEqual(names({ minSeverity: "High" }), ["Late high", "Other system"]);
  assert.deepEqual(names({ overdue: true }), ["Late high"]);
  assert.deepEqual(names({ dueWithin: 30 }), ["Soon"]);
  assert.deepEqual(names({ status: "accepted" }), ["Accepted"]);
  assert.deepEqual(names({ status: "closed" }), ["Done"]);
  assert.deepEqual(names({ q: "smith" }), ["Other system"]);
  assert.deepEqual(names({ source: "ACAS / Nessus" }), ["Soon"]);
  assert.deepEqual(names({ system: 2 }), ["Other system"]);
  assert.deepEqual(names({ sort: "severity" }), ["Other system", "Late high", "Soon"]);
  assert.deepEqual(names({ sort: "age" }), ["Late high", "Soon", "Other system"]);
});

test("summary, aging and roll-up", () => {
  const s = summarize(items, today);
  assert.deepEqual([s.open, s.late, s.high, s.accepted, s.dueIn30, s.noMilestones], [3, 1, 2, 1, 1, 1]);
  assert.equal(s.oldest, 545);
  assert.equal(s.medianAge, 58);
  assert.deepEqual(s.aging.map((b) => b.n), [0, 2, 0, 0, 1]);
  const r = bySystem(items, today);
  assert.deepEqual(r.map((x) => [x.acronym, x.open, x.late, x.high]), [["DMA", 2, 1, 1], ["ECS", 1, 0, 1]]);
});

test("CSV rows", () => {
  const row = csvRow(items[0], today);
  assert.equal(row[10], "Yes");
  assert.equal(row[11], 545);
  assert.ok(late(items[0], today) && !late(items[2], today));
});

test("beyond the remediation timeline: filter, count and CSV column, only with the timelines", async () => {
  const { DEFAULT_TIMELINES } = await import("../src/lib/remediation-core.ts");
  const t = DEFAULT_TIMELINES;
  const f = { ...readFilter({ beyond: "1" }) };
  assert.equal(f.beyond, true);
  assert.deepEqual(applyFilter(items, f, today, t).map((i) => i.weakness).sort(), ["Late high", "Other system"]);
  assert.equal(applyFilter(items, f, today).length, 3, "without timelines the filter is not applied");
  assert.equal(summarize(items, today, t).beyond, 2);
  assert.equal(summarize(items, today).beyond, 0);
  const col = CSV_HEAD.indexOf("Days Beyond Remediation Timeline");
  assert.equal(csvRow(items[0], today, t)[col], 488, "High: due 2025-07-01, scheduled 2026-11-01");
  assert.equal(csvRow(items[1], today, t)[col], "");
  assert.equal(csvRow(items[4], today, t)[col], 121, "Very High: due 2026-10-31, scheduled 2027-03-01");
});

const accCols = (r: (string | number)[]) => [r[CSV_HEAD.indexOf("Risk Acceptance Expires")], r[CSV_HEAD.indexOf("Risk Acceptance State")]];
test("risk acceptances expired, expiring or without an expiry: filter, count and CSV columns", () => {
  const xs = [
    it({ weakness: "No expiry", status: "Risk Accepted" }),
    it({ weakness: "Lapsed", status: "Risk Accepted", acceptance_expires: "2026-11-01" }),
    it({ weakness: "Current", status: "Risk Accepted", acceptance_expires: "2027-06-01" }),
    it({ weakness: "Open item", acceptance_expires: "2026-11-01" }),
  ];
  const f = readFilter({ status: "all", acc: "1" });
  assert.equal(f.acceptance, true);
  assert.deepEqual(applyFilter(xs, f, today).map((i) => i.weakness).sort(), ["Lapsed", "No expiry"]);
  assert.equal(summarize(xs, today).acceptanceAction, 2);
  assert.deepEqual(accCols(csvRow(xs[1], today)), ["2026-11-01", "Expired"]);
  assert.deepEqual(accCols(csvRow(xs[3], today)), ["", ""], "not risk accepted");
});

test("open items with an overdue milestone: filter, summary and CSV", () => {
  const xs = [it({ weakness: "Slipping", milestones: 3, milestones_overdue: 2 }), it({ weakness: "Accepted slipping", status: "Risk Accepted", milestones_overdue: 1 }), it({ weakness: "Fine" })];
  const f = readFilter({ ms: "1" });
  assert.equal(f.msOverdue, true);
  assert.deepEqual(applyFilter(xs, { ...f, status: "all" }, today).map((i) => i.weakness), ["Slipping"], "only open items count");
  assert.equal(summarize(xs, today).msOverdue, 1);
  const col = CSV_HEAD.indexOf("Milestones Overdue");
  assert.deepEqual(xs.map((i) => csvRow(i, today)[col]), [2, "", 0]);
});
