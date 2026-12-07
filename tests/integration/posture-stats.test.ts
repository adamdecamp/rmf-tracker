// The ConMon page's SQL-only counts agree with systemStats, which the Portfolio uses, on the cases the rules turn on;
// contingency gaps read only the CP controls they ask about, in either revision's IDs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
// The test catalog is empty: add the controls these tests select.
const seed = (ids: string[]) => ids.forEach((c, i) => run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, ?, ?, ?, 'TEST control', ?)", c, c.startsWith("r4_") ? "rev4" : "rev5", c.replace("r4_", "").slice(0, 2), c.toUpperCase(), `zz-ps-${c}-${i}`));
const KEYS = ["total", "assessPct", "overdueAssessments", "implLate", "implNoDate", "poamOpen", "poamLate", "poamHigh"] as const;

test("postureStats gives systemStats' counts: inherited statuses, blank dates, due dates, tailored-out controls and POA&M items", async () => {
  const { systemStats, postureStats } = await import("../../src/lib/systems.ts");
  seed(["ac-1", "ac-2", "ac-3", "ac-4", "ac-5", "ac-6", "ac-7", "au-1", "au-2", "au-3", "au-4", "au-5", "au-6", "cm-1"]);
  const same = (sid: number) => { const a = systemStats(sid), b = postureStats(sid); for (const k of KEYS) assert.equal(b[k], a[k], k); return b; };
  const empty = system("TEST pstats empty");
  assert.deepEqual(same(empty), { total: 0, assessPct: 0, overdueAssessments: 0, implLate: 0, implNoDate: 0, poamOpen: 0, poamLate: 0, poamHigh: 0 });

  const provider = system("TEST pstats provider"), sid = system("TEST pstats system");
  const ctl = (s: number, c: string, o: Record<string, string | number | null>) => {
    const cols = Object.keys(o);
    run(`INSERT INTO system_controls(system_id, control_id${cols.map((k) => ", " + k).join("")}) VALUES (?, ?${cols.map(() => ", ?").join("")})`, s, c, ...Object.values(o));
  };
  ctl(provider, "ac-1", { impl_status: "Implemented", assess_status: "Satisfied" });
  ctl(provider, "ac-2", { impl_status: "Implemented", assess_status: "" }); // blank at the provider: the system's own status counts
  // Inherited: the provider's Satisfied counts; with the provider blank, the system's own Other Than Satisfied counts.
  ctl(sid, "ac-1", { control_type: "Common", inherited_from: provider, impl_status: "Planned", assess_status: "Other Than Satisfied", planned_date: null });
  ctl(sid, "ac-2", { control_type: "Common", inherited_from: provider, impl_status: "Planned", assess_status: "Other Than Satisfied" });
  // Own controls: not implemented past the planned date, with none, with a blank one, with a future one, and implemented.
  ctl(sid, "ac-3", { impl_status: "Planned", planned_date: day(-3) });
  ctl(sid, "ac-4", { impl_status: "Not Implemented", planned_date: null });
  ctl(sid, "ac-5", { impl_status: "Partially Implemented", planned_date: "" });
  ctl(sid, "ac-6", { impl_status: "Planned", planned_date: `${day(30)}T00:00:00Z` });
  ctl(sid, "ac-7", { impl_status: "Implemented", planned_date: null, assess_status: "Not Applicable" });
  // Assessments: due yesterday (overdue), due today (not overdue), a timestamp, a blank, and never.
  ctl(sid, "au-1", { impl_status: "Implemented", assess_status: "Satisfied", last_assessed: day(-31), assess_frequency_days: 30 });
  ctl(sid, "au-2", { impl_status: "Implemented", assess_status: "Satisfied", last_assessed: day(-30), assess_frequency_days: 30 });
  ctl(sid, "au-3", { impl_status: "Implemented", assess_status: "Satisfied", last_assessed: `${day(-400)} 10:00:00`, assess_frequency_days: 365 });
  ctl(sid, "au-4", { impl_status: "Implemented", last_assessed: "" });
  ctl(sid, "au-5", { impl_status: "Implemented", last_assessed: null });
  // Tailored out: never counted.
  ctl(sid, "au-6", { included: 0, impl_status: "Planned", planned_date: day(-10), last_assessed: day(-900) });
  // A provider's control that isn't Common for the system isn't taken from the provider.
  ctl(sid, "cm-1", { inherited_from: provider, impl_status: "Implemented", assess_status: "Not Assessed" });
  const poam = (status: string, sev: string, sched: string | null) => run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion) VALUES (?, 'TEST', ?, ?, ?)", sid, sev, status, sched);
  poam("Open", "High", day(-1)); poam("Ongoing", "Very High", day(10)); poam("Open", "Low", null); poam("Completed", "High", day(-50)); poam("Risk Accepted", "High", day(-50));

  assert.deepEqual(same(sid), { total: 13, assessPct: 38, overdueAssessments: 2, implLate: 1, implNoDate: 2, poamOpen: 3, poamLate: 1, poamHigh: 2 });
  same(provider);

  // The dashboard's grouped figures agree with systemStats on the same systems, and a system with nothing gets zeros.
  const { dashboardStats } = await import("../../src/lib/systems.ts");
  const ds = dashboardStats();
  for (const id of [empty, provider, sid]) {
    const x = systemStats(id), y = ds(id);
    for (const k of Object.keys(y) as (keyof typeof y)[]) assert.equal(y[k], x[k], `dashboard ${k} of system ${id}`);
  }
  assert.equal(ds(-1).total, 0);
});

test("contingency gaps from CP-6, CP-7 and CP-9 in either revision; other controls don't matter", async () => {
  const { gaps } = await import("../../src/lib/contingency.ts");
  const { withRev } = await import("../../src/lib/rev.ts");
  seed(["cp-6", "cp-7", "cp-9", "ac-1", "r4_cp-6", "r4_cp-7", "r4_cp-9"]);
  const ids = (sid: number) => gaps(sid).map((g) => g.control).filter((c) => ["CP-6", "CP-7", "CP-9"].includes(c));
  const r5 = system("TEST cp gaps rev5"), r4 = system("TEST cp gaps rev4");
  for (const c of ["cp-6", "cp-9", "ac-1"]) run("INSERT INTO system_controls(system_id, control_id) VALUES (?, ?)", r5, c);
  run("INSERT INTO system_controls(system_id, control_id, included) VALUES (?, 'cp-7', 0)", r5);
  for (const c of ["cp-6", "cp-7", "cp-9"]) run("INSERT INTO system_controls(system_id, control_id) VALUES (?, ?)", r4, withRev("rev4", c));
  assert.deepEqual(ids(r5), ["CP-6", "CP-9"], "a tailored-out CP-7 isn't asked about");
  assert.deepEqual(ids(r4), ["CP-6", "CP-7", "CP-9"], "Rev 4 IDs are read too");
  run("INSERT INTO contingency_profiles(system_id, alt_storage, alt_processing, backup_frequency) VALUES (?, 'TEST site', 'TEST site', 'Daily')", r4);
  assert.deepEqual(ids(r4), []);
});

test("ZT Target readiness from the lean query matches the full roll-up, in every mode; none with the module off", async () => {
  const { ztTargetReady, ztReadiness, ztData, toOscalId } = await import("../../src/lib/zt.ts");
  const { systemControls } = await import("../../src/lib/systems.ts");
  const { portfolio } = await import("../../src/lib/portfolio.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const { user, role } = await import("./fixtures.ts");
  // Controls from the Target-level activities, so the readiness turns on them.
  const target = [...new Set(ztData().acts.filter((a) => a.level === "Target").flatMap((a) => a.controls))].slice(0, 24).map(toOscalId);
  seed(target);
  const provider = system("TEST zt provider"), sid = system("TEST zt system");
  const STATUS = [["Implemented", "Satisfied"], ["Planned", "Not Assessed"], ["Partially Implemented", "Other Than Satisfied"], ["Implemented", "Not Applicable"], ["Not Implemented", "Not Assessed"], ["Implemented", "Not Assessed"]];
  target.forEach((c, i) => {
    const [impl, assess] = STATUS[i % STATUS.length];
    run("INSERT INTO system_controls(system_id, control_id, impl_status, assess_status) VALUES (?,?,?,?)", provider, c, "Implemented", i % 2 ? "Satisfied" : "");
    if (i % 7 === 6) return; // not in the system
    run("INSERT INTO system_controls(system_id, control_id, impl_status, assess_status, included, control_type, inherited_from) VALUES (?,?,?,?,?,?,?)",
      sid, c, impl, assess, i % 11 === 10 ? 0 : 1, i % 4 === 3 ? "Common" : "System-Specific", i % 4 === 3 ? provider : null);
  });
  for (const mode of ["standard", "strict", "threshold"] as const) {
    const full = ztReadiness(systemControls(sid), mode, 80).levels["Target"]?.ready ?? null;
    assert.equal(ztTargetReady(sid, mode, 80), full, mode);
  }
  assert.notEqual(ztTargetReady(sid), null);
  assert.equal(ztTargetReady(system("TEST zt empty")), null);

  const admin = user({ admin: true, name: "zt-admin" });
  role(admin, sid, "ISSM");
  const row = () => portfolio(admin).find((r) => r.s.id === sid)!;
  assert.equal(row().ztTarget, ztTargetReady(sid));
  try {
    setModules(null, MODULE_IDS.filter((x) => x !== "zerotrust"));
    assert.equal(row().ztTarget, null, "not worked out with the Zero Trust module off");
  } finally { setModules(null, [...MODULE_IDS]); }
});
