import { test } from "node:test";
import assert from "node:assert/strict";
import { appointmentRoles, appointmentState, appointmentCheck, appointmentReminders, appointmentKey, type Appointment, type Holder } from "../src/lib/appointments-core.ts";

const today = "2026-11-29";
const ROLES = ["AO", "AODR", "SO", "ISSM", "ISSO", "SCA", "CCP", "PO", "VIEW"];
const a = (o: Partial<Appointment>): Appointment => ({ user_id: 1, role: "ISSM", signed_on: "2026-01-10", appointed_by: "COL Smith, PM", reference: "Memo 26-004", artifact_id: null, expires_on: null, ...o });

test("which roles need a written appointment", () => {
  assert.deepEqual(appointmentRoles(null, ROLES), ["AO", "ISSM", "ISSO", "SCA"], "defaults when the organization has not chosen");
  assert.deepEqual(appointmentRoles("", ROLES), [], "an empty choice means none");
  assert.deepEqual(appointmentRoles("ISSM, ISSO,BOGUS,ISSM", ROLES), ["ISSM", "ISSO"]);
});

test("appointment state by its end date", () => {
  assert.equal(appointmentState(undefined, today), "None");
  assert.equal(appointmentState(a({}), today), "Current");
  assert.equal(appointmentState(a({ expires_on: "2027-01-15" }), today), "Ending soon");
  assert.equal(appointmentState(a({ expires_on: "2027-06-30" }), today), "Current");
  assert.equal(appointmentState(a({ expires_on: "2026-11-28" }), today), "Ended");
});

test("check: holders of required roles without a current appointment", () => {
  const holders: Holder[] = [
    { user_id: 1, role: "ISSM", name: "Pat Lee" }, { user_id: 2, role: "ISSO", name: "Sam Roe" }, { user_id: 3, role: "AO", name: "Gen Ray" },
    { user_id: 4, role: "SO", name: "Kim Fox" }, { user_id: 2, role: "SCA", name: "Sam Roe" },
  ];
  const appts = new Map([
    [appointmentKey(1, "ISSM"), a({})],
    [appointmentKey(3, "AO"), a({ user_id: 3, role: "AO", expires_on: "2026-10-01" })],
    [appointmentKey(2, "SCA"), a({ user_id: 2, role: "SCA", expires_on: "2026-12-15" })],
  ]);
  assert.deepEqual(appointmentCheck(holders, appts, ["AO", "ISSM", "ISSO", "SCA"], today), { required: 4, missing: ["ISSO Sam Roe"], ended: ["AO Gen Ray"], ending: ["SCA Sam Roe"] });
  assert.deepEqual(appointmentCheck(holders, appts, [], today), { required: 0, missing: [], ended: [], ending: [] });
  const out = appointmentReminders({ id: 7, name: "DMA" }, holders, appts, today);
  assert.deepEqual(out.map((r) => `${r.urgency} | ${r.title}`), [
    "Overdue | Gen Ray's appointment as AO ended 2026-10-01; renew it or reassign the role.",
    "Due soon | Sam Roe's appointment as SCA ends 2026-12-15.",
  ]);
  assert.ok(out.every((r) => r.kind === "Appointment" && r.path === "/systems/7/prepare#roles" && r.roles.join() === "ISSM,SO"));
});
