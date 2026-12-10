import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { myQueue } from "../../src/lib/systems.ts";
import { closuresWaitingOn } from "../../src/lib/sod.ts";
import { user, system, role } from "./fixtures.ts";

test("a decommissioned system's open reviews and closure requests leave the approvals queues", () => {
  const issm = user(), isso = user(), admin = user({ admin: true });
  const live = system("TEST live queue system"), gone = system("TEST gone queue system");
  for (const s of [live, gone]) { role(issm, s, "ISSM"); role(isso, s, "ISSO"); }
  for (const s of [live, gone]) {
    run("INSERT INTO workflows(system_id, kind, submitted_by) VALUES (?, 'categorization', ?)", s, isso.id);
    const p = Number(run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST weakness', 'High', 'Open')", s).lastInsertRowid);
    run("INSERT INTO poam_closures(poam_id, system_id, to_status, justification, requested_by) VALUES (?,?,?,?,?)", p, s, "Completed", "TEST fixed", isso.id);
  }
  const systemsIn = (rows: { system_id: number }[]) => [...new Set(rows.map((r) => r.system_id))].sort();
  assert.deepEqual(systemsIn(closuresWaitingOn(issm)), [live, gone].sort());
  assert.ok(systemsIn(myQueue(admin.id, true)).includes(gone));
  run("UPDATE systems SET disposed_at = datetime('now'), lifecycle = 'Disposed', ato_status = 'Decommissioned' WHERE id = ?", gone);
  assert.deepEqual(systemsIn(closuresWaitingOn(issm)), [live]);
  assert.ok(!systemsIn(myQueue(admin.id, true)).includes(gone));
  assert.ok(!systemsIn(myQueue(issm.id, false)).includes(gone));
});
