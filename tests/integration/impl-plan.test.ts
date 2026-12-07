// Control implementation plans across a system: the picture, counts, reminder, CSV, posture, readiness and metrics.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system, unit } from "./fixtures.ts";

test("controls past their planned date or without one are counted, reminded and exported", async () => {
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { implPlanPicture } = await import("../../src/lib/impl-plan.ts");
  const { systemStats } = await import("../../src/lib/systems.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { controlsCsv } = await import("../../src/lib/oscal.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { facts, checks } = await import("../../src/lib/readiness.ts");
  const { orgMetrics } = await import("../../src/lib/metrics.ts");
  const admin = user({ admin: true });
  const u = unit("TEST plan unit"), sid = system("TEST plan system", u);
  for (const [i, c] of ["ac-1", "ac-2", "ac-3", "ac-7", "ac-8", "au-2"].entries()) {
    run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), `zz-plan-${i}`);
    run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, ?, 'Implemented')", sid, c);
  }
  const set = (cid: string, status: string, date: string | null, type = "System-Specific") => run("UPDATE system_controls SET impl_status = ?, planned_date = ?, control_type = ? WHERE system_id = ? AND control_id = ?", status, date, type, sid, cid);
  set("ac-2", "Planned", "2020-01-01"); set("ac-3", "Partially Implemented", null); set("ac-7", "Planned", "2099-01-01");
  set("ac-8", "Planned", new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)); set("au-2", "Planned", "2020-01-01", "Common");
  const p = implPlanPicture(sid);
  assert.deepEqual([p.late, p.dueSoon, p.noDate, p.pending], [["AC-2"], ["AC-8"], ["AC-3"], 4]);
  const st = systemStats(sid);
  assert.deepEqual([st.implLate, st.implNoDate], [1, 1], "counted in the same pass as the assessment figures");
  const rem = gatherReminders().find((r) => r.system_id === sid && r.kind === "Schedule" && /planned implementation/.test(r.title))!;
  assert.equal(rem.urgency, "Overdue"); assert.match(rem.title, /\(AC-2\); 1 planned within 30 days \(AC-8\)/);
  const lines = controlsCsv(getSystem(sid)!).split(/\r?\n/);
  assert.match(lines[0], /,Planned Implementation,Implementation Plan,Evidence$/);
  assert.match(lines.find((l) => l.startsWith("AC-2,"))!, /,2020-01-01,Late,$/);
  assert.match(lines.find((l) => l.startsWith("AC-3,"))!, /,,No date,$/);
  assert.match(lines.find((l) => l.startsWith("AC-1,"))!, /,,,[^,]*$/, "implemented: no plan");
  const ps = posture(sid);
  assert.deepEqual([ps.implLate, ps.implNoDate], [1, 1]);
  assert.equal(new Map(checks(facts(sid)).map((c) => [c.id, c])).get("impl-plan")!.status, "warn");
  const m = new Map(orgMetrics(admin, u, false).flatMap((g) => g.metrics).map((x) => [x.key, x]));
  assert.deepEqual([m.get("ctl_impl_late")!.value, m.get("ctl_impl_no_date")!.value], [1, 1]);
});
