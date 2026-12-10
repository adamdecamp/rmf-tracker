import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { appointmentKey } from "../../src/lib/appointments-core.ts";
import { saveAppointment, removeAppointment, appointments, appointmentPicture, setAppointmentRoles, owningRolesOf, roleHolders } from "../../src/lib/appointments.ts";
import { user, system, role } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test("role appointments: only for a role the person holds, with sane dates; required roles show what is missing", () => {
  const admin = user({ admin: true }), issm = user(), ao = user(), outsider = user();
  const sys = system("TEST appointment system"), other = system("TEST appointment other");
  role(issm, sys, "ISSM"); role(ao, sys, "AO");
  setAppointmentRoles(admin, ["AO", "ISSM", "NOT-A-ROLE"]);
  let pic = appointmentPicture(sys);
  assert.deepEqual(pic.roles, ["AO", "ISSM"]);
  assert.equal(pic.check.required, 2);
  assert.equal(pic.check.missing.length, 2);
  const x = { user_id: ao.id, role: "AO", signed_on: day(-10), appointed_by: "TEST CIO", reference: "TEST memo", artifact_id: null, expires_on: day(365) };
  assert.throws(() => saveAppointment(issm, sys, { ...x, user_id: outsider.id }), /does not hold that role/);
  assert.throws(() => saveAppointment(issm, sys, { ...x, signed_on: "" }), /date the appointment was signed/);
  assert.throws(() => saveAppointment(issm, sys, { ...x, signed_on: day(5) }), /in the future/);
  assert.throws(() => saveAppointment(issm, sys, { ...x, expires_on: day(-20) }), /end after it is signed/);
  assert.throws(() => saveAppointment(issm, sys, { ...x, signed_on: "not a date" }), /Signed: enter a date/);
  // A document from another system is not linked.
  const foreign = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST letter', 'Evidence', 'l.pdf', 'appt-l', 'application/pdf', 1, 'appt-sha')", other).lastInsertRowid);
  saveAppointment(issm, sys, { ...x, artifact_id: foreign });
  const a = appointments(sys).get(appointmentKey(ao.id, "AO"))!;
  assert.equal(a.artifact_id, null);
  assert.equal(a.signed_on, day(-10));
  pic = appointmentPicture(sys);
  assert.equal(pic.check.missing.length, 1, "only the ISSM still needs an appointment");
  // Saving again replaces; removing takes it away.
  saveAppointment(issm, sys, { ...x, reference: "TEST memo 2" });
  assert.equal(appointments(sys).size, 1);
  removeAppointment(issm, sys, ao.id, "AO");
  assert.equal(appointments(sys).size, 0);
});

test("role holders count only active accounts; owning roles mark an assessor as not independent", () => {
  const so = user(), sca = user(), gone = user();
  const sys = system("TEST holders system");
  role(so, sys, "SO"); role(so, sys, "SCA"); role(sca, sys, "SCA"); role(gone, sys, "ISSO");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  assert.ok(!roleHolders(sys).some((h) => h.user_id === gone.id));
  assert.deepEqual(owningRolesOf(sys, so.id), ["SO"]);
  assert.deepEqual(owningRolesOf(sys, sca.id), []);
  assert.deepEqual(owningRolesOf(sys, null), []);
});
