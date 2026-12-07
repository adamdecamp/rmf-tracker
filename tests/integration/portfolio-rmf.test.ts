// The portfolio row carries each system's control and POA&M checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("portfolio rows count findings off the POA&M, overdue milestones and owner gaps", async () => {
  const { portfolioRows } = await import("../../src/lib/portfolio.ts");
  const admin = user({ admin: true });
  const sid = system("TEST portfolio rmf");
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('si-3', 'rev5', 'si', 'SI-3', 'TEST control', 'zz-pf-1')");
  run("INSERT INTO system_controls(system_id, control_id, impl_status, assess_status) VALUES (?, 'si-3', 'Implemented', 'Other Than Satisfied')", sid);
  const p = Number(run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST unowned', 'High', 'Open')", sid).lastInsertRowid);
  run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?, 'TEST', '2020-01-01')", p);
  const r = portfolioRows(admin).find((x) => x.id === sid)!;
  assert.deepEqual([r.rmf!.otsUntracked, r.rmf!.msOverdue, r.rmf!.ownerGaps], [1, 1, 1]);
});
