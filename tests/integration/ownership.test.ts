// Work needing a new owner: a role removed, an account disabled, a serious item never assigned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("owners who lost their role or account, and High items with no owner", async () => {
  const { ownerPicture } = await import("../../src/lib/ownership.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const sid = system("TEST ownership");
  const keep = user({ name: "TEST keeps role" }), moved = user({ name: "TEST role removed" }), gone = user({ name: "TEST disabled" }), viewer = user({ name: "TEST read only" });
  run("INSERT INTO system_roles(system_id, user_id, role) VALUES (?, ?, 'ISSO')", sid, keep.id);
  run("INSERT INTO system_roles(system_id, user_id, role) VALUES (?, ?, 'ISSO')", sid, gone.id);
  run("INSERT INTO system_roles(system_id, user_id, role) VALUES (?, ?, 'VIEW')", sid, viewer.id);
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  const item = (w: string, sev: string, owner: number | null, status = "Open") => Number(run("INSERT INTO poam_items(system_id, weakness, severity, owner_id, status) VALUES (?, ?, ?, ?, ?)", sid, w, sev, owner, status).lastInsertRowid);
  const fine = item("TEST fine", "High", keep.id), orphan = item("TEST orphan", "Low", moved.id), dis = item("TEST disabled owner", "Moderate", gone.id), ro = item("TEST read-only owner", "Moderate", viewer.id);
  const none = item("TEST none", "Very High", null); item("TEST unowned low", "Low", null); item("TEST closed orphan", "High", moved.id, "Completed");
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('cp-9', 'rev5', 'cp', 'CP-9', 'TEST control', 'zz-own-1')");
  run("INSERT INTO system_controls(system_id, control_id, owner_id) VALUES (?, 'cp-9', ?)", sid, moved.id);

  const o = ownerPicture(sid);
  assert.deepEqual(o.poam.map((g) => [Number(g.key), g.gap]).sort((a, b) => (a[0] as number) - (b[0] as number)),
    [[orphan, "Owner has no role"], [dis, "Owner disabled"], [ro, "Owner has no role"], [none, "No owner"]]);
  assert.ok(!o.poam.some((g) => Number(g.key) === fine));
  assert.deepEqual(o.controls.map((g) => [g.key, g.gap, g.owner]), [["cp-9", "Owner has no role", moved.display_name]]);
  assert.equal(posture(sid).ownerGaps, 5);
  const rem = gatherReminders().find((r) => r.system_id === sid && r.path.endsWith("poam?own=gap"))!;
  assert.match(rem.title, /^3 open POA&M items are owned by someone who can no longer own them here/);
});
