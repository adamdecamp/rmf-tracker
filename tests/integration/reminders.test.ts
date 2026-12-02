import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { gatherReminders } from "../../src/lib/reminders.ts";
import { user, system } from "./fixtures.ts";

test("the reminder digest includes expiring library evidence and overdue applicability reviews", () => {
  const owner = user(), admin = user({ admin: true });
  const sys = system("TEST reminder system");
  const ctl = Number(run("INSERT INTO lib_controls(ref, title, owner_id) VALUES ('TEST-REM-1', 'TEST control', ?)", owner.id).lastInsertRowid);
  run("INSERT INTO lib_evidence(control_id, kind, title, collected_on, valid_until, review, added_by) VALUES (?, 'Access review', 'TEST expiring review', '2026-01-01', date('now', '+10 days'), 'Accepted', ?)", ctl, admin.id);
  run("INSERT INTO profile_applicability(family, system_id, decision, rationale, review_by, decided_by) VALUES ('pci-dss', ?, 'Applies', 'TEST', date('now', '-1 day'), ?)", sys, admin.id);
  const r = gatherReminders();
  const ev = r.find((x) => x.kind === "Evidence" && /TEST expiring review/.test(x.title));
  assert.ok(ev); assert.deepEqual(ev!.users, [owner.id]); assert.equal(ev!.urgency, "Due soon");
  const ap = r.find((x) => x.kind === "Review" && /Applicability of/.test(x.title) && x.system_id === sys);
  assert.ok(ap); assert.deepEqual(ap!.roles, ["ISSM", "SO"]);
});
