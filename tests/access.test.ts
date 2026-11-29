import { test } from "node:test";
import assert from "node:assert/strict";
import { createProblem, supervisorProblem, approverProblem, approverRoles, robCurrent, roleConflicts, accessNotice, type Req } from "../src/lib/access-core.ts";

const ok = { requesterId: 1, supervisorId: 2, supervisorActive: true, role: "ISSO", justification: "Assigned as ISSO for the DMA program office.", alreadyHasRole: false, duplicatePending: false, robAcknowledged: true, systemOpen: true };
const r = (o: Partial<Req> = {}): Req => ({ requester_id: 1, supervisor_id: 2, supervisor_decided_by: null, role: "ISSO", status: "Pending supervisor", ...o });

test("creating a request", () => {
  assert.equal(createProblem(ok), null);
  assert.match(createProblem({ ...ok, role: "Root" })!, /Choose a role/);
  assert.match(createProblem({ ...ok, alreadyHasRole: true })!, /already hold/);
  assert.match(createProblem({ ...ok, duplicatePending: true })!, /pending request/);
  assert.match(createProblem({ ...ok, justification: "need it" })!, /at least 20/);
  assert.match(createProblem({ ...ok, supervisorId: null })!, /supervisor/);
  assert.match(createProblem({ ...ok, supervisorId: 1 })!, /can't be you/);
  assert.match(createProblem({ ...ok, robAcknowledged: false })!, /rules of behavior/);
  assert.match(createProblem({ ...ok, systemOpen: false })!, /not accepting/);
});

test("supervisor step", () => {
  assert.equal(supervisorProblem(r(), 2, false, true, ""), null);
  assert.match(supervisorProblem(r(), 3, false, true, "")!, /named supervisor/);
  assert.equal(supervisorProblem(r(), 3, true, true, ""), null); // administrator stands in
  assert.match(supervisorProblem(r(), 1, true, true, "")!, /own request/);
  assert.match(supervisorProblem(r(), 2, false, false, " ")!, /why/);
  assert.match(supervisorProblem(r({ status: "Pending approval" }), 2, false, true, "")!, /not waiting/);
});

test("approval step", () => {
  const p = r({ status: "Pending approval", supervisor_decided_by: 2 });
  assert.deepEqual(approverRoles("ISSO"), ["ISSM", "SO"]);
  assert.deepEqual(approverRoles("SCA"), ["AO"]);
  assert.equal(approverProblem(p, 5, ["ISSM"], false, true, ""), null);
  assert.match(approverProblem(p, 5, ["ISSO"], false, true, "")!, /ISSM or SO/);
  assert.match(approverProblem({ ...p, role: "ISSM" }, 5, ["ISSM"], false, true, "")!, /system's AO/);
  assert.equal(approverProblem({ ...p, role: "ISSM" }, 6, ["AO"], false, true, ""), null);
  assert.match(approverProblem(p, 2, ["ISSM"], true, true, "")!, /approved this request as supervisor/);
  assert.match(approverProblem(p, 1, ["ISSM"], true, true, "")!, /own request/);
  assert.equal(approverProblem(p, 7, [], true, true, ""), null);
  assert.match(approverProblem(p, 5, ["ISSM"], false, false, "")!, /why/);
});

test("rules of behavior acknowledgement", () => {
  assert.ok(robCurrent("2026-11-01", "2026-11-01"));
  assert.ok(!robCurrent("2026-01-01", "2026-11-01"));
  assert.ok(!robCurrent(null, "2026-11-01"));
});

test("role conflicts", () => {
  assert.match(roleConflicts("ISSO", ["SCA"])!, /assessor independence/);
  assert.match(roleConflicts("AO", ["SO", "VIEW"])!, /Also holds SO.*separation of duties/);
  assert.equal(roleConflicts("ISSO", ["ISSM", "VIEW"]), null);
  assert.equal(roleConflicts("VIEW", ["SCA"]), null);
});

test("e-mail notices", () => {
  const a = { requester: "Test ISSO", role: "SCA", system_name: "DMA", justification: "Cover assessments." };
  assert.match(accessNotice("to-supervisor", a).subject, /from Test ISSO needs your approval/);
  assert.match(accessNotice("to-approver", { ...a, approverRoles: ["AO"] }).body, /needs the system's AO/);
  assert.match(accessNotice("decided", { ...a, status: "Approved" }).subject, /was approved/);
  assert.match(accessNotice("decided", { ...a, status: "Denied", note: "Independence" }).body, /Reason: Independence/);
});
