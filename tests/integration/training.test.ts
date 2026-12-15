// Required training against the database: courses, completions, the import, a system's role holders, and the reminders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { saveCourse, deleteCourse, recordCompletion, deleteCompletion, importCompletions, everyonesTraining, myTraining, systemTraining, exportTraining } from "../../src/lib/training.ts";
import { gatherReminders } from "../../src/lib/reminders.ts";
import { user, system, role } from "./fixtures.ts";

const admin = user({ admin: true, name: "train-admin" });
const isso = user({ name: "train-isso" }), staff = user({ name: "train-staff" });
const sys = system("TEST training system");
role(isso, sys, "ISSO");
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test("courses: added, validated, and not deleted while they hold records", async () => {
  const id = await saveCourse(admin, { name: "TEST Awareness", kind: "Awareness", months: 12, audience: ["everyone", "ISSO"], description: "", active: true });
  await assert.rejects(saveCourse(admin, { name: "test awareness", kind: "Awareness", months: 12, audience: ["everyone"], description: "", active: true }), /already a course/);
  await assert.rejects(saveCourse(admin, { name: "TEST X", kind: "Awareness", months: 500, audience: ["everyone"], description: "", active: true }), /Months valid/);
  await assert.rejects(saveCourse(admin, { name: "TEST Y", kind: "Awareness", months: 12, audience: [], description: "", active: true }), /Choose who/);
  await recordCompletion(admin, { user_id: staff.id, course_id: id, completed_on: daysAgo(10), expires_on: "", reference: "C-1" });
  await assert.rejects(deleteCourse(admin, id), /retire it instead/);
  await assert.rejects(recordCompletion(admin, { user_id: staff.id, course_id: id, completed_on: "2999-01-01", expires_on: "", reference: "" }), /future/);
});

test("role-based training applies to the system's role holders and shows on its Prepare page", async () => {
  const rb = await saveCourse(admin, { name: "TEST ISSO role-based", kind: "Role-based", months: 12, audience: ["ISSO"], description: "", active: true });
  let st = (await systemTraining(sys)).find((p) => p.id === isso.id)!;
  assert.equal(st.items.find((i) => i.course.id === rb)!.status, "Missing");
  await recordCompletion(admin, { user_id: isso.id, course_id: rb, completed_on: daysAgo(400), expires_on: "", reference: "" });
  st = (await systemTraining(sys)).find((p) => p.id === isso.id)!;
  assert.equal(st.items.find((i) => i.course.id === rb)!.status, "Expired");
  const mine = await myTraining(isso);
  assert.ok(mine.some((i) => i.course.id === rb));
  assert.ok(!(await myTraining(staff)).some((i) => i.course.id === rb), "staff hold no ISSO role");
  // The ISSO hears about their own course; administrators get the counts.
  const rem = gatherReminders(today).filter((r) => r.kind === "Training");
  assert.ok(rem.some((r) => r.users?.[0] === isso.id && /TEST ISSO role-based expired/.test(r.title)));
  assert.ok(rem.some((r) => r.users?.includes(admin.id) && /^Required training:/.test(r.title)));
});

test("import records new completions once and explains refused rows; export lists status", async () => {
  const id = await saveCourse(admin, { name: "TEST Insider threat", kind: "Insider threat", months: 12, audience: ["everyone"], description: "", active: true });
  const rows = [["Username", "Course", "Completed"], [staff.username, "TEST Insider threat", daysAgo(5)], ["no.such.user", "TEST Insider threat", daysAgo(5)]];
  assert.match(await importCompletions(admin, rows, true), /^1 row can be recorded\. 1 not:/);
  assert.match(await importCompletions(admin, rows, false), /^Recorded 1 completion\./);
  assert.match(await importCompletions(admin, rows, false), /^Recorded 0 completions; 1 already recorded\./);
  const me = (await everyonesTraining()).people.find((p) => p.id === staff.id)!;
  assert.equal(me.items.find((i) => i.course.id === id)!.status, "Current");
  assert.match(await exportTraining(), new RegExp(`${staff.username},Test User \\d+,TEST Insider threat,Insider threat,Current`));
  const rec = (await import("../../src/lib/training.ts")).historyOf(staff.id);
  const first = (await rec).find((r) => r.course === "TEST Insider threat")!;
  await deleteCompletion(admin, first.id);
  run("UPDATE training_courses SET active = 0 WHERE id = ?", id);
  assert.ok(!(await everyonesTraining()).people.find((p) => p.id === staff.id)!.items.some((i) => i.course.id === id), "a retired course no longer applies");
});
