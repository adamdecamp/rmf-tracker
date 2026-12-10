import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { accessWaitingOn } from "../../src/lib/access.ts";
import { user, system, role } from "./fixtures.ts";

test("access requests fall to administrators when the only approver's account is disabled", () => {
  const admin = user({ admin: true }), issm = user(), requester = user(), supervisor = user();
  const sys = system("TEST access approver system");
  role(issm, sys, "ISSM");
  const id = Number(run("INSERT INTO access_requests(user_id, system_id, role, justification, supervisor_id, rob_version, status, supervisor_decided_by) VALUES (?,?,?,?,?,?,?,?)",
    requester.id, sys, "ISSO", "TEST need", supervisor.id, "1", "Pending approval", supervisor.id).lastInsertRowid);
  const waiting = (u: typeof admin) => accessWaitingOn(u).asApprover.map((a) => a.id);
  assert.deepEqual(waiting(issm), [id]);
  assert.deepEqual(waiting(admin), [], "an active ISSM can act, so the administrator isn't asked");
  run("UPDATE users SET active = 0 WHERE id = ?", issm.id);
  assert.deepEqual(waiting(admin), [id], "with the ISSM disabled, the request reaches an administrator");
});

test("a request whose supervisor was disabled reaches an administrator for the supervisor step", () => {
  const admin = user({ admin: true }), requester = user(), supervisor = user();
  const sys = system("TEST access supervisor system");
  const id = Number(run("INSERT INTO access_requests(user_id, system_id, role, justification, supervisor_id, rob_version, status) VALUES (?,?,?,?,?,?,?)",
    requester.id, sys, "ISSO", "TEST need", supervisor.id, "1", "Pending supervisor").lastInsertRowid);
  const waiting = (u: typeof admin) => accessWaitingOn(u).asSupervisor.map((a) => a.id);
  assert.deepEqual(waiting(supervisor), [id]);
  assert.deepEqual(waiting(admin), []);
  run("UPDATE users SET active = 0 WHERE id = ?", supervisor.id);
  assert.deepEqual(waiting(admin), [id]);
});
