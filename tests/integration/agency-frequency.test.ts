// Agency assessment frequencies applied to a system and logged; comparing baselines from the catalog; the CMS HVA checks
// in a system's registration picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { all, get, run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const cms = JSON.parse(fs.readFileSync("data/cms/cms-ars-5.2.json", "utf8")) as { baselines: Record<string, string[]>; hva: string[]; controls: Record<string, { assess?: string }> };
const seed = (ids: Iterable<string>) => { for (const c of ids) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c); };

test("CMS frequencies: planned, applied (tighten only, then lengthen too) and logged", async () => {
  const { applyBaseline } = await import("../../src/lib/systems.ts");
  const { frequencyPlan, applyFrequencyPlan } = await import("../../src/lib/agency-frequency.ts");
  seed(cms.baselines.high);
  const sid = system("TEST cms frequencies"), u = user(); role(u, sid, "ISSO");
  applyBaseline(sid, "cms-moderate");
  const p = frequencyPlan(sid)!;
  assert.equal(p.source, "CMS ARS 5.2");
  assert.ok(p.tighten.length > 0 && p.lengthen.length > 0, "monthly and quarterly controls to tighten, three-year ones to lengthen");
  const r = applyFrequencyPlan(u, sid, false);
  assert.equal(r.tightened, p.tighten.length); assert.equal(r.lengthened, 0);
  const after = frequencyPlan(sid)!;
  assert.equal(after.tighten.length, 0); assert.equal(after.lengthen.length, p.lengthen.length, "lengthening waits to be asked");
  const monthly = p.tighten.find((c) => c.to === 30)!;
  assert.equal(get<{ d: number }>("SELECT assess_frequency_days AS d FROM system_controls WHERE system_id = ? AND control_id = ?", sid, monthly.control_id)!.d, 30);
  assert.equal(applyFrequencyPlan(u, sid, true).lengthened, p.lengthen.length);
  assert.equal(frequencyPlan(sid)!.lengthen.length, 0);
  const logs = all<{ action: string; details: string }>("SELECT action, details FROM audit_log WHERE system_id = ? AND action LIKE 'Set assessment frequencies%'", sid);
  assert.equal(logs.length, 2);
  assert.match(logs[0].details, new RegExp(`${monthly.control_id.replace(".", "\\.")}: 365 -> 30 days`));
  const nist = system("TEST nist no plan"); applyBaseline(nist, "nist-low");
  assert.equal(frequencyPlan(nist), null);
  assert.throws(() => applyFrequencyPlan(u, nist, false), /sets no assessment frequencies/);
});

test("comparing baselines from the catalog: NIST Moderate against CMS Moderate", async () => {
  const { baselineControls } = await import("../../src/lib/systems.ts");
  const { compareBaselines } = await import("../../src/lib/baseline-core.ts");
  seed(cms.baselines.high);
  const c = baselineControls("cms-moderate");
  assert.equal(c.rev, "rev5");
  assert.ok(c.controls.every((x) => cms.baselines.moderate.includes(x.id)));
  assert.throws(() => baselineControls("cnssi-cia"), /fixed level/);
  const r = compareBaselines(c.controls, baselineControls("cms-high").controls);
  assert.equal(r.onlyA.length, 0, "CMS Moderate is inside CMS High");
});

test("registration: a designated HVA on CMS Moderate is told to apply CMS's HVA overlay, and stops being told once it has", async () => {
  const { applyBaseline, applyOverlay } = await import("../../src/lib/systems.ts");
  const { registrationPicture, saveRegistration, registration } = await import("../../src/lib/registration.ts");
  seed([...cms.baselines.high, ...cms.hva]);
  const sid = system("TEST cms hva"), u = user(); role(u, sid, "ISSO");
  applyBaseline(sid, "cms-moderate");
  const texts = () => registrationPicture(sid).checks.map((c) => c.text).join("\n");
  assert.doesNotMatch(texts(), /CMS's HVA overlay/);
  saveRegistration(u, sid, { ...registration(sid), hva: true, hva_id: "HVA-TEST-1" });
  assert.match(texts(), /CMS's HVA overlay (is|are) not selected/);
  applyOverlay(sid, "cms-hva");
  assert.doesNotMatch(texts(), /CMS's HVA overlay/);
  saveRegistration(u, sid, { ...registration(sid), hva: false, hva_id: "" });
  assert.match(texts(), /HVA overlay is applied, but the system is not designated/);
});

test("portfolio: each system's baseline, controls missing from it and agency frequencies short, and the baseline in a posture report", async () => {
  const { applyBaseline } = await import("../../src/lib/systems.ts");
  const { portfolioRows } = await import("../../src/lib/portfolio.ts");
  const { buildPostureReport } = await import("../../src/lib/posture-report.ts");
  seed(cms.baselines.high);
  const admin = user({ admin: true });
  const sid = system("TEST portfolio cms");
  applyBaseline(sid, "cms-moderate");
  const gone = cms.baselines.moderate[0];
  run("DELETE FROM system_controls WHERE system_id = ? AND control_id = ?", sid, gone);
  const none = system("TEST portfolio none");
  const rows = portfolioRows(admin);
  const r = rows.find((x) => x.id === sid)!;
  assert.equal(r.baseline, "cms-moderate"); assert.equal(r.baselineName, "CMS ARS 5.2 Moderate");
  assert.equal(r.baselineMissing, 1, `${gone} was removed`);
  assert.ok(r.agencyFreqShort! > 0); assert.equal(r.agencyFreqSource, "CMS ARS 5.2");
  assert.equal(rows.find((x) => x.id === none)!.baseline, null);
  const rep = buildPostureReport(admin, { systems: true } as never);
  assert.equal(rep.systems!.find((s) => s.name === "TEST portfolio cms")!.baseline, "CMS ARS 5.2 Moderate");
  assert.equal("baseline" in rep.systems!.find((s) => s.name === "TEST portfolio none")!, false);
});

test("security metrics, readiness and the systems API carry the baseline and agency frequencies", async () => {
  const { applyBaseline } = await import("../../src/lib/systems.ts");
  const { orgMetrics } = await import("../../src/lib/metrics.ts");
  const { readiness } = await import("../../src/lib/readiness.ts");
  const { applyFrequencyPlan } = await import("../../src/lib/agency-frequency.ts");
  const { createToken } = await import("../../src/lib/api.ts");
  const { setSetting } = await import("../../src/lib/db.ts");
  const systemsRoute = await import("../../src/app/api/v1/systems/route.ts");
  seed(cms.baselines.high);
  const admin = user({ admin: true });
  const sid = system("TEST metrics cms");
  applyBaseline(sid, "cms-low");
  const m = new Map(orgMetrics(admin, null, false).flatMap((g) => g.metrics).map((x) => [x.key, x]));
  assert.ok(m.get("bl_family_cms")!.value >= 1);
  assert.ok(m.get("bl_agency_short")!.value > 0, "CMS Low has monthly and quarterly controls a new system assesses yearly");
  const rd = () => readiness(sid).checks.find((c) => c.id === "agency-frequency")!;
  assert.notEqual(rd().status, "pass");
  applyFrequencyPlan(admin, sid, false);
  assert.equal(rd().status, "pass");
  setSetting("api_enabled", "1");
  const tok = createToken(admin, "TEST systems api", "read", 30);
  const res = await systemsRoute.GET(new Request("https://ramp.example.test/api/v1/systems", { headers: { authorization: `Bearer ${tok}` } }));
  const body = await res.json() as { systems: { id: number; baseline: string | null; baseline_name: string | null }[] };
  const mine = body.systems.find((x) => x.id === sid)!;
  assert.deepEqual([mine.baseline, mine.baseline_name], ["cms-low", "CMS ARS 5.2 Low"]);
});

test("agency marks: the controls CSV carries the system's frequency and CMS's, and the marks go when the module is off", async () => {
  const { applyBaseline, getSystem } = await import("../../src/lib/systems.ts");
  const { agencyMarksFor } = await import("../../src/lib/agency-frequency.ts");
  const { controlsCsv } = await import("../../src/lib/oscal.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  seed(cms.baselines.high);
  const sid = system("TEST marks cms");
  applyBaseline(sid, "cms-low");
  const monthly = cms.baselines.low.find((id) => /^monthly/i.test(cms.controls[id]?.assess ?? ""))!;
  const s = getSystem(sid)!;
  assert.equal(agencyMarksFor(s, [monthly])!.marks[monthly].days, 30);
  const lines = controlsCsv(s).split(/\r?\n/);
  const head = lines[0].split(",");
  assert.deepEqual(head.slice(-6, -3), ["Assessment Frequency (days)", "Agency Assessment Frequency", "Agency Marks"]);
  const line = lines.find((l) => l.startsWith(`${monthly.toUpperCase()},`))!;
  assert.match(line, /,365,"?Monthly[^,]*\(CMS ARS 5\.2\)/);
  try {
    setModules(null, MODULE_IDS.filter((x) => x !== "cms"));
    assert.equal(agencyMarksFor(s, [monthly]), null);
    assert.match(controlsCsv(s).split(/\r?\n/).find((l) => l.startsWith(`${monthly.toUpperCase()},`))!, /,365,,,,No date,$/, "then the planned implementation date (none), plan state and evidence (not assessed)");
  } finally { setModules(null, [...MODULE_IDS]); }
  const nist = system("TEST marks nist"); applyBaseline(nist, "nist-low");
  assert.equal(agencyMarksFor(getSystem(nist)!, ["ac-2"]), null);
});

test("assessment scopes: due by the end date, DHS core controls and CMS's more-than-yearly controls, offered only where they apply", async () => {
  const { applyBaseline } = await import("../../src/lib/systems.ts");
  const { assessmentScope, scopeChoices, assessForecast } = await import("../../src/lib/assess-schedule.ts");
  const dhs = JSON.parse(fs.readFileSync("data/dhs/dhs-4300a-attachment-cc.json", "utf8")) as { baselines: Record<string, string[]>; core: { id: string }[] };
  seed([...cms.baselines.high, ...dhs.baselines.high]);
  const day = "2026-12-05";
  // CMS: the more-than-yearly scope is CMS's monthly and quarterly controls.
  const c = system("TEST scope cms"); applyBaseline(c, "cms-low");
  const frequent = cms.baselines.low.filter((id) => /^(monthly|quarterly)/i.test(cms.controls[id]?.assess ?? ""));
  assert.deepEqual(assessmentScope(c, "agency_frequent", { day }).sort(), [...frequent].sort());
  assert.ok(scopeChoices(c).some((x) => x.v === "agency_frequent")); assert.ok(!scopeChoices(c).some((x) => x.v === "agency_core"));
  assert.throws(() => assessmentScope(c, "agency_core", { day }), /doesn't set that scope/);
  // Due by the end date: one control assessed recently drops out; the rest have never been assessed.
  const recent = cms.baselines.low[0];
  run("UPDATE system_controls SET last_assessed = ?, assess_frequency_days = 365 WHERE system_id = ? AND control_id = ?", "2026-11-01", c, recent);
  const due = assessmentScope(c, "due_end", { day, end: "2027-03-01" });
  assert.ok(!due.includes(recent)); assert.equal(due.length, assessmentScope(c, "all", { day }).length - 1);
  assert.ok(assessmentScope(c, "due_end", { day, end: "2027-11-01" }).includes(recent));
  assert.throws(() => assessmentScope(c, "due_end", { day }), /Set the end date/);
  const f = assessForecast(c, day);
  assert.equal(f.months.find((m) => m.month === "2027-11")!.due, 1); assert.equal(f.neverAssessed, due.length);
  // DHS: core controls in the baseline.
  const d = system("TEST scope dhs"); applyBaseline(d, "dhs-moderate");
  const core = dhs.core.map((x) => x.id).filter((id) => dhs.baselines.moderate.includes(id));
  assert.deepEqual(assessmentScope(d, "agency_core", { day }).sort(), [...core].sort());
  assert.ok(scopeChoices(d).some((x) => x.v === "agency_core"));
  // NIST: neither agency scope.
  const n = system("TEST scope nist"); applyBaseline(n, "nist-low");
  assert.ok(!scopeChoices(n).some((x) => x.v.startsWith("agency_")));
  assert.throws(() => assessmentScope(n, "agency_core", { day }), /doesn't set that scope/);
  assert.throws(() => assessmentScope(n, "bogus", { day }), /Choose a scope/);
});

test("assessments due across the organization: the portfolio forecast, the due-soon count and metric, and the digest reminder", async () => {
  const { applyBaseline } = await import("../../src/lib/systems.ts");
  const { assessForecast } = await import("../../src/lib/assess-schedule.ts");
  const { sumForecasts } = await import("../../src/lib/assess-schedule-core.ts");
  const { portfolioRows } = await import("../../src/lib/portfolio.ts");
  const { orgMetrics } = await import("../../src/lib/metrics.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  seed(cms.baselines.high);
  const admin = user({ admin: true });
  const a = system("TEST due org a"), b = system("TEST due org b");
  applyBaseline(a, "cms-low"); applyBaseline(b, "cms-low");
  const [c1, c2] = cms.baselines.low;
  const soon = new Date(Date.now() - 350 * 86400000).toISOString().slice(0, 10), late = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  run("UPDATE system_controls SET last_assessed = ?, assess_frequency_days = 365 WHERE system_id = ? AND control_id = ?", soon, a, c1);
  run("UPDATE system_controls SET last_assessed = ?, assess_frequency_days = 365 WHERE system_id = ? AND control_id = ?", late, b, c2);
  const rows = portfolioRows(admin), row = rows.find((x) => x.id === a)!, rowB = rows.find((x) => x.id === b)!;
  assert.equal(row.assessDueSoon, 1);
  assert.deepEqual(row.assessForecast, assessForecast(a), "the portfolio row carries the Assess step's forecast");
  const day = new Date().toISOString().slice(0, 10);
  const two = sumForecasts([row.assessForecast!, rowB.assessForecast!], day);
  assert.equal(two.overdue, row.assessForecast!.overdue + 1); assert.equal(two.neverAssessed, row.assessForecast!.neverAssessed * 2, "each system has one assessed control");
  const m = new Map(orgMetrics(admin, null, false).flatMap((g) => g.metrics).map((x) => [x.key, x]));
  assert.ok(m.get("ctl_due_soon")!.value >= 1);
  const rem = gatherReminders().filter((x) => x.kind === "Assessment" && (x.system_id === a || x.system_id === b));
  assert.deepEqual(rem.map((x) => [x.system_id, x.urgency]).sort(), [[a, "Due soon"], [b, "Overdue"]].sort());
});
