// Security metrics: the security controls group from real records, with inherited controls taking the provider's status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system, unit } from "./fixtures.ts";

test("security controls roll up over the unit's systems; inherited controls take the provider's status; tailored-out ones don't count", async () => {
  const { orgMetrics } = await import("../../src/lib/metrics.ts");
  const ids = ["tm-1", "tm-2", "tm-3", "tm-4", "tm-5", "tm-6"];
  for (const c of ids) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', 'tm', ?, 'TEST control', ?)", c, c.toUpperCase(), c);
  const admin = user({ admin: true }), u = unit("TEST Controls Unit");
  const a = system("TEST controls A", u), b = system("TEST controls B", u), provider = system("TEST controls provider");
  const add = (sys: number, id: string, impl: string, assess: string, extra: { last?: string; included?: number; type?: string; from?: number } = {}) =>
    run(`INSERT INTO system_controls(system_id, control_id, impl_status, assess_status, last_assessed, assess_frequency_days, included, control_type, inherited_from) VALUES (?,?,?,?,?,?,?,?,?)`,
      sys, id, impl, assess, extra.last ?? null, 365, extra.included ?? 1, extra.type ?? "System-Specific", extra.from ?? null);
  add(a, ids[0], "Implemented", "Satisfied", { last: new Date().toISOString().slice(0, 10) });
  add(a, ids[1], "Implemented", "Other Than Satisfied", { last: "2020-01-01" });
  add(a, ids[2], "Planned", "Not Assessed");
  add(a, ids[3], "Planned", "Not Assessed", { included: 0 });
  add(provider, ids[4], "Implemented", "Satisfied");
  add(a, ids[4], "Planned", "Not Assessed", { type: "Common", from: provider });
  add(b, ids[5], "Not Applicable", "Not Applicable");
  const m = new Map(orgMetrics(admin, u, false).flatMap((g) => g.metrics).map((x) => [x.key, x]));
  const v = (k: string) => [m.get(k)!.value, m.get(k)!.of];
  assert.deepEqual(v("ctl_systems"), [2, 2]);
  assert.equal(m.get("ctl_total")!.value, 5, "the tailored-out control isn't counted");
  assert.deepEqual(v("ctl_implemented"), [4, 5], "the inherited control is implemented at the provider");
  assert.deepEqual(v("ctl_satisfied"), [3, 5]);
  assert.deepEqual(v("ctl_ots"), [1, 5]);
  assert.deepEqual(v("ctl_not_assessed"), [1, 5]);
  assert.deepEqual(v("ctl_overdue"), [1, 5]);
  assert.deepEqual(v("ctl_systems_implemented"), [1, 2]);
});
