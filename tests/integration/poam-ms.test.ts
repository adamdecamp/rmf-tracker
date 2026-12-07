// Overdue POA&M milestones through the system picture, ConMon posture, reminders, the org list and My work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("overdue milestones on open items reach posture, reminders, the org list and the owner", async () => {
  const { msPicture } = await import("../../src/lib/poam-ms.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { orgPoamItems, applyFilter, readFilter } = await import("../../src/lib/poam-org.ts");
  const { myWork } = await import("../../src/lib/assign.ts");
  const admin = user({ admin: true }), owner = user({ name: "TEST ms owner" });
  const sid = system("TEST milestones");
  run("INSERT INTO system_roles(system_id, user_id, role) VALUES (?, ?, 'ISSO')", sid, owner.id);
  const item = (w: string, status: string, sched: string | null) => Number(run("INSERT INTO poam_items(system_id, weakness, status, scheduled_completion, owner_id) VALUES (?, ?, ?, ?, ?)", sid, w, status, sched, owner.id).lastInsertRowid);
  const a = item("TEST slipping", "Ongoing", "2099-01-01"), b = item("TEST accepted", "Risk Accepted", "2099-01-01"), c = item("TEST on track", "Open", "2099-01-01");
  const ms = (p: number, due: string, status = "Pending") => run("INSERT INTO poam_milestones(poam_id, description, due_date, status) VALUES (?, 'TEST milestone', ?, ?)", p, due, status);
  ms(a, "2020-01-01"); ms(a, "2020-02-01"); ms(a, "2020-03-01", "Complete"); ms(b, "2020-01-01"); ms(c, "2098-01-01"); ms(c, "2099-06-01");

  const p = msPicture(sid);
  assert.deepEqual(p.overdue.map((x) => [x.poam_id, x.n]), [[a, 2]]);
  assert.deepEqual(p.after.map((x) => x.poam_id), [c]);
  assert.equal(posture(sid).poamMsOverdue, 1);
  const rem = gatherReminders().find((r) => r.system_id === sid && r.path === `/poam?system=${sid}&ms=1`)!;
  assert.match(rem.title, /^2 POA&M milestones are overdue on 1 open item \(#\d+ TEST slipping\)/);
  const items = orgPoamItems(admin, null).filter((i) => i.system_id === sid);
  assert.deepEqual(applyFilter(items, { ...readFilter({ ms: "1" }), status: "all" }, new Date().toISOString().slice(0, 10)).map((i) => i.id), [a]);
  assert.equal(myWork(owner).poams.find((x) => x.id === a)!.state, "Milestone overdue");
  assert.equal(myWork(owner).poams.find((x) => x.id === c)!.state, "Open");
});
