// Contingency plans across systems: the systems the user can see, with the same plan gaps gaps() gives each one, from a
// handful of queries for all of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const seed = (ids: string[]) => ids.forEach((c, i) => run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, ?, ?, ?, 'TEST control', ?)", c, c.startsWith("r4_") ? "rev4" : "rev5", c.replace("r4_", "").slice(0, 2), c.toUpperCase(), `zz-cpx-${c}-${i}`));

test("contingency across systems: visibility, disposed systems, test due state and the same gaps as each system's page", async () => {
  const { contingencyAcross, gaps } = await import("../../src/lib/contingency.ts");
  seed(["cp-6", "cp-7", "cp-9", "r4_cp-6", "r4_cp-9"]);
  const ready = system("TEST cpx ready"), stale = system("TEST cpx stale"), bare = system("TEST cpx bare"), r4 = system("TEST cpx rev4"), hidden = system("TEST cpx hidden"), gone = system("TEST cpx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const art = Number(run("INSERT INTO artifacts(system_id, title, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST plan', 'p.pdf', 'p', 'application/pdf', 1, 'x')", ready).lastInsertRowid);

  // A complete plan, tested lately: nothing missing.
  run("INSERT INTO contingency_profiles(system_id, plan_artifact_id, plan_approved_on, alt_storage, alt_processing, backup_frequency) VALUES (?, ?, ?, 'TEST site', 'TEST site', 'Daily')", ready, art, day(-100));
  run("INSERT INTO contingency_functions(system_id, name, priority, mtd_hours, rto_hours, rpo_hours) VALUES (?, 'TEST payroll', 1, 72, 24, 4)", ready);
  for (const c of ["cp-6", "cp-7", "cp-9"]) run("INSERT INTO system_controls(system_id, control_id) VALUES (?, ?)", ready, c);
  run("INSERT INTO contingency_tests(system_id, test_date, kind, result) VALUES (?, ?, 'Tabletop exercise', 'Met')", ready, day(-30));
  // Tested over a year ago, then only a backup restore since; the later exercise fell short is older still. RTO over MTD.
  run("INSERT INTO contingency_profiles(system_id, alt_storage) VALUES (?, '')", stale);
  run("INSERT INTO contingency_functions(system_id, name, priority, mtd_hours, rto_hours, rpo_hours) VALUES (?, 'TEST web', 1, 24, 48, NULL)", stale);
  run("INSERT INTO contingency_functions(system_id, name, priority, mtd_hours, rto_hours, rpo_hours) VALUES (?, 'TEST mail', 2, 72, 24, 4)", stale);
  run("INSERT INTO system_controls(system_id, control_id) VALUES (?, 'cp-6')", stale);
  run("INSERT INTO system_controls(system_id, control_id, included) VALUES (?, 'cp-9', 0)", stale);
  run("INSERT INTO contingency_tests(system_id, test_date, kind, result) VALUES (?, ?, 'Functional exercise', 'Partially met')", stale, day(-400));
  run("INSERT INTO contingency_tests(system_id, test_date, kind, result) VALUES (?, ?, 'Tabletop exercise', 'Not met')", stale, day(-500));
  run("INSERT INTO contingency_tests(system_id, test_date, kind, result) VALUES (?, ?, 'Backup restoration test', 'Met')", stale, day(-5));
  // Rev 4 control IDs count as selected too.
  for (const c of ["r4_cp-6", "r4_cp-9"]) run("INSERT INTO system_controls(system_id, control_id) VALUES (?, ?)", r4, c);

  const admin = user({ admin: true, name: "cpx-admin" }), viewer = user({ name: "cpx-view" });
  for (const s of [ready, stale, bare, r4]) role(viewer, s, "ISSO");
  const mine = contingencyAcross(viewer).filter((x) => x.s.name.startsWith("TEST cpx"));
  assert.deepEqual(mine.map((x) => x.s.name).sort(), ["TEST cpx bare", "TEST cpx ready", "TEST cpx rev4", "TEST cpx stale"], "systems the user can't see and disposed systems left out");
  for (const { s, sum } of mine) {
    const g = gaps(s.id);
    assert.equal(sum.gaps, g.length, `${s.name}: gap count`);
    assert.deepEqual(sum.gapControls, [...new Set(g.map((x) => x.control))].sort(), `${s.name}: gap controls`);
  }
  const by = (id: number) => mine.find((x) => x.s.id === id)!.sum;
  assert.deepEqual([by(ready).state, by(ready).gaps, by(ready).plan, by(ready).functions, by(ready).lastResult], ["Current", 0, true, 1, "Met"]);
  assert.deepEqual([by(stale).state, by(stale).last, by(stale).lastKind, by(stale).lastResult], ["Overdue", day(-400), "Functional exercise", "Partially met"], "the backup restore doesn't count as the CP-4 test");
  assert.ok(by(stale).gapControls.includes("CP-6") && !by(stale).gapControls.includes("CP-9"), "a tailored-out CP-9 asks nothing");
  assert.equal(by(bare).state, "Never tested");
  assert.ok(by(r4).gapControls.includes("CP-6") && by(r4).gapControls.includes("CP-9"));
  assert.deepEqual(mine.map((x) => x.s.id).slice(0, 1), [stale], "overdue first");
  assert.equal(mine.at(-1)!.s.id, ready, "current with no gaps last");

  const every = contingencyAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
});
