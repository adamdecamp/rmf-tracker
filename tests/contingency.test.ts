import { test } from "node:test";
import assert from "node:assert/strict";
import { functionProblem, functionOutcome, overall, planGaps, reviewOutcomeFor, hours, hoursText, recoveredText, type Func, type Profile } from "../src/lib/contingency-core.ts";

const f = (id: number, rto: number | null, rpo: number | null, mtd: number | null = 72): Func => ({ id, name: `Fn ${id}`, priority: id, mtd_hours: mtd, rto_hours: rto, rpo_hours: rpo });

test("objectives: RTO within MTD", () => {
  assert.equal(functionProblem({ name: "Payroll", mtd_hours: 72, rto_hours: 24, rpo_hours: 4 }), null);
  assert.match(functionProblem({ name: "Payroll", mtd_hours: 12, rto_hours: 24, rpo_hours: 4 })!, /cannot be longer than the MTD/);
  assert.match(functionProblem({ name: " ", mtd_hours: null, rto_hours: null, rpo_hours: null })!, /Name/);
  assert.match(functionProblem({ name: "X", mtd_hours: -1, rto_hours: null, rpo_hours: null })!, /MTD must be/);
  assert.equal(hours(""), null);
  assert.equal(hours("1.257"), 1.26);
  assert.throws(() => hours("abc"));
});

test("test outcomes against RTO and RPO", () => {
  assert.deepEqual(functionOutcome(f(1, 24, 4), 20, 2), { function_id: 1, recovery_hours: 20, data_loss_hours: 2, met: true, why: "" });
  assert.equal(functionOutcome(f(1, 24, 4), 30, 2).why, "recovered in 30 h against an RTO of 24 h");
  assert.equal(functionOutcome(f(1, 24, 4), 10, 6).met, false);
  assert.equal(functionOutcome(f(1, 24, 4), null, null).met, null);
  const o = [functionOutcome(f(1, 24, 4), 20, 2), functionOutcome(f(2, 8, 1), 12, 0)];
  assert.equal(overall(o), "Partially met");
  assert.equal(overall([o[0]]), "Met");
  assert.equal(overall([o[1]]), "Not met");
  assert.equal(overall([functionOutcome(f(3, 8, 1), null, null)]), null);
  assert.equal(reviewOutcomeFor("Partially met"), "Completed with findings");
  assert.equal(reviewOutcomeFor(null), "Completed");
});

test("plan gaps read against the selected controls", () => {
  const p: Profile = { alt_storage: "", alt_processing: "", backup_frequency: "", backup_location: "", plan_artifact_id: null, plan_approved_on: null };
  const gaps = planGaps(p, [], new Set(["cp-6", "cp-7", "cp-9"]), null, "2026-11-28");
  assert.deepEqual(gaps.map((g) => g.control), ["CP-2", "CP-2", "CP-2", "CP-6", "CP-7", "CP-9", "CP-4"]);
  const full: Profile = { alt_storage: "Site B vault", alt_processing: "Site B", backup_frequency: "Nightly incremental, weekly full", backup_location: "Site B", plan_artifact_id: 3, plan_approved_on: "2026-01-10" };
  assert.deepEqual(planGaps(full, [f(1, 24, 4)], new Set(["cp-6", "cp-7", "cp-9"]), "2026-06-01", "2026-11-28"), []);
  assert.match(planGaps(full, [f(1, 24, 4)], new Set(), "2025-06-01", "2026-11-28")[0].text, /more than a year/);
  assert.equal(planGaps(full, [f(1, 24, null)], new Set(), "2026-06-01", "2026-11-28")[0].text, "Fn 1: MTD, RTO and RPO are not all set.");
  assert.deepEqual(planGaps({ ...full, alt_storage: "" }, [f(1, 24, 4)], new Set(), "2026-06-01", "2026-11-28"), [], "CP-6 not selected: no gap");
});

test("printing objectives and test outcomes for the plan summary", () => {
  assert.equal(hoursText(null), "—");
  assert.equal(hoursText(12), "12 h");
  assert.equal(hoursText(24), "24 h", "a day stays in hours");
  assert.equal(hoursText(72), "3 days");
  assert.equal(hoursText(50), "50 h");
  const out = JSON.stringify([functionOutcome(f(1, 12, 4), 10, 2), functionOutcome(f(2, 72, 24), 80, 12), functionOutcome(f(3, 24, 4), null, null)]);
  assert.equal(recoveredText(out), "1 of 2 functions recovered within objectives", "a function not measured is left out");
  assert.equal(recoveredText(JSON.stringify([functionOutcome(f(1, 12, 4), 10, 2)])), "1 of 1 function recovered within objectives");
  assert.equal(recoveredText(""), "");
  assert.equal(recoveredText("not json"), "");
  assert.equal(recoveredText("{}"), "");
});

test("across systems: test due state, filters, most urgent first, and the CSV row", async () => {
  const { cpSummary, cpMatches, cpOrder, cpFilterOf, cpCsvRow } = await import("../src/lib/contingency-core.ts");
  const today = "2026-12-07";
  const plan: Profile = { alt_storage: "", alt_processing: "", backup_frequency: "", backup_location: "", plan_artifact_id: 4, plan_approved_on: "2026-01-10" };
  const t = (d: string, result: string | null = "Met") => ({ test_date: d, kind: "Tabletop exercise", result });
  const S = (last: ReturnType<typeof t> | null, gaps: { control: string }[] = [], p: Profile | null = plan) => cpSummary(p, [f(1, 4, 1)], last, gaps, today);
  // Due 365 days after the last test: overdue once that has passed, due soon within 60 days, current before.
  assert.equal(S(t("2025-12-07")).state, "Due soon", "due today");
  assert.equal(S(t("2025-12-06")).state, "Overdue");
  assert.equal(S(t("2026-02-05")).state, "Due soon", "due in 60 days");
  assert.equal(S(t("2026-02-06")).state, "Current");
  assert.equal(S(null).state, "Never tested");
  assert.equal(S(null).due, null);
  assert.equal(S(t("2026-03-01")).due, "2027-03-01");
  // Overdue agrees with planGaps' CP-4 gap, which fires on a test more than 365 days old.
  for (const d of ["2025-12-06", "2025-12-07"])
    assert.equal(S(t(d)).state === "Overdue", planGaps(plan, [f(1, 4, 1)], new Set(), d, today).some((g) => g.control === "CP-4"), d);

  const cur = S(t("2026-06-01")), soon = S(t("2026-01-01")), over = S(t("2025-01-01")), never = S(null), short = S(t("2026-06-01", "Partially met")), failed = S(t("2026-06-01", "Not met"));
  const gappy = S(t("2026-06-01"), [{ control: "CP-9" }, { control: "CP-2" }, { control: "CP-2" }]), noPlan = S(t("2026-06-01"), [], null);
  const m = (k: Parameters<typeof cpMatches>[1]) => [cur, soon, over, never, short, failed, gappy, noPlan].map((x) => cpMatches(x, k));
  assert.deepEqual(m("attention"), [false, true, true, true, true, true, true, false]);
  assert.deepEqual(m("overdue"), [false, false, true, true, false, false, false, false]);
  assert.deepEqual(m("soon"), [false, true, false, false, false, false, false, false]);
  assert.deepEqual(m("notmet"), [false, false, false, false, true, true, false, false]);
  assert.deepEqual(m("noplan"), [false, false, false, false, false, false, false, true]);
  assert.ok(m("all").every(Boolean));
  assert.deepEqual([cpFilterOf(null), cpFilterOf("bogus"), cpFilterOf("notmet")], ["attention", "attention", "notmet"]);
  assert.deepEqual([cur, gappy, short, soon, never, over].sort(cpOrder), [over, never, soon, short, gappy, cur], "overdue, never tested, due soon, then a test that fell short, then plan gaps");
  assert.deepEqual(gappy.gapControls, ["CP-2", "CP-9"]);
  assert.deepEqual(cpCsvRow(gappy), ["Current", "2027-06-01", "2026-06-01", "Tabletop exercise", "Met", "Yes", "2026-01-10", "1", "3", "CP-2 CP-9"]);
  assert.deepEqual(cpCsvRow(S(null, [], null)).slice(0, 7), ["Never tested", "", "", "", "", "No", ""]);
});
