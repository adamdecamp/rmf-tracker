// Required training: who a course applies to, when a completion stops being current, the import, and the reminders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, applies, courseStatus, expiryOf, personTraining, parseImport, trainingReminders, worst, audienceOf, audienceText, type Course, type Completion } from "../src/lib/training-core.ts";

const course = (id: number, o: Partial<Course> = {}): Course => ({ id, name: `Course ${id}`, kind: "Awareness", months_valid: 12, audience: '["everyone"]', description: "", active: 1, ...o });
const done = (course_id: number, completed_on: string, o: Partial<Completion> = {}): Completion => ({ id: Math.floor(Math.random() * 1e9), user_id: 1, course_id, completed_on, expires_on: null, reference: "", ...o });
const T = "2026-12-15";

test("months are added keeping the day, or the month's last day", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2025-12-15", 12), "2026-12-15");
  assert.equal(addMonths("2026-03-10", 36), "2029-03-10");
});

test("who a course applies to: everyone, administrators, or holders of a role on any system; retired courses don't apply", () => {
  const isso = { id: 1, is_admin: 0, roles: ["ISSO"] }, admin = { id: 2, is_admin: 1, roles: [] }, nobody = { id: 3, is_admin: 0, roles: [] };
  const roleBased = course(1, { audience: '["ISSO","ISSM"]' }), priv = course(2, { audience: '["admins"]' }), all = course(3);
  assert.deepEqual([isso, admin, nobody].map((p) => applies(roleBased, p)), [true, false, false]);
  assert.deepEqual([isso, admin, nobody].map((p) => applies(priv, p)), [false, true, false]);
  assert.deepEqual([isso, admin, nobody].map((p) => applies(all, p)), [true, true, true]);
  assert.equal(applies(course(4, { active: 0 }), isso), false);
  assert.deepEqual(audienceOf('["ISSO","bogus"]'), ["ISSO"]);
  assert.equal(audienceText(["ISSM", "ISSO"]), "ISSMs, ISSOs");
  assert.equal(audienceText([]), "Nobody yet");
});

test("status: current, due within 30 days, expired, missing; the latest completion decides; a recorded expiry wins", () => {
  const c = course(1);
  assert.equal(courseStatus(c, [], T).status, "Missing");
  assert.deepEqual(courseStatus(c, [done(1, "2026-03-01")], T), { course: c, status: "Current", completed_on: "2026-03-01", expires: "2027-03-01" });
  assert.equal(courseStatus(c, [done(1, "2026-01-10")], T).status, "Due soon");
  assert.equal(courseStatus(c, [done(1, "2025-12-14")], T).status, "Expired");
  assert.equal(courseStatus(c, [done(1, "2024-01-01"), done(1, "2026-06-01")], T).status, "Current", "the newer one counts");
  assert.equal(courseStatus(c, [done(1, "2026-06-01", { expires_on: "2026-12-01" })], T).status, "Expired", "its own expiry");
  assert.equal(courseStatus(course(2, { months_valid: 0 }), [done(2, "2001-01-01")], T).status, "Current", "never expires");
  assert.equal(courseStatus(c, [done(1, "2027-01-01")], T).status, "Missing", "a future date doesn't count yet");
  assert.equal(expiryOf({ completed_on: "2026-01-31", expires_on: null }, { months_valid: 1 }), "2026-02-28");
  assert.equal(worst(["Current", "Due soon", "Missing"]), "Missing");
  assert.equal(worst(["Missing", "Expired"]), "Expired");
});

test("a person's list holds only courses that apply, worst first", () => {
  const items = personTraining({ id: 1, is_admin: 0, roles: ["ISSO"] }, [course(1, { name: "A" }), course(2, { name: "B", audience: '["ISSO"]' }), course(3, { audience: '["admins"]' })], [done(1, "2026-11-01")], T);
  assert.deepEqual(items.map((i) => [i.course.name, i.status]), [["B", "Missing"], ["A", "Current"]]);
});

test("import: people by username or email, courses by name, dates in either form, and reasons for rows refused", () => {
  const people = [{ id: 7, username: "jane.doe", email: "Jane@Example.mil" }, { id: 8, username: "bob", email: null }];
  const courses = [{ id: 1, name: "Cyber Awareness Challenge" }];
  const r = parseImport([
    ["User Name", "E-mail", "Course", "Completion Date", "Expiration Date", "Certificate"],
    ["jane.doe", "", "cyber awareness challenge", "2026-10-01", "", "CERT-1"],
    ["", "jane@example.mil", "Cyber Awareness Challenge", "10/02/2026", "10/02/2027", ""],
    ["nobody", "", "Cyber Awareness Challenge", "2026-10-01", "", ""],
    ["bob", "", "Unknown course", "2026-10-01", "", ""],
    ["bob", "", "Cyber Awareness Challenge", "soon", "", ""],
    ["bob", "", "Cyber Awareness Challenge", "2027-01-01", "", ""],
    ["bob", "", "Cyber Awareness Challenge", "2026-10-01", "2026-01-01", ""],
    ["", "", "", "", "", ""],
  ], courses, people, T);
  assert.deepEqual(r.ok, [
    { user_id: 7, course_id: 1, completed_on: "2026-10-01", expires_on: null, reference: "CERT-1" },
    { user_id: 7, course_id: 1, completed_on: "2026-10-02", expires_on: "2027-10-02", reference: "" },
  ]);
  assert.equal(r.problems.length, 5);
  assert.match(r.problems[0], /^Row 4: no active account for nobody/);
  assert.match(r.problems[1], /no course named "Unknown course"/);
  assert.match(r.problems[3], /in the future/);
  assert.match(r.problems[4], /expires before/);
  assert.throws(() => parseImport([["Name", "Date"]], courses, people, T), /must name the columns/);
  const snake = parseImport([["username", "course", "completed_on", "expires_on", "reference"], ["bob", "Cyber Awareness Challenge", "2026-10-01", "", "C-9"]], courses, people, T);
  assert.deepEqual(snake.ok, [{ user_id: 8, course_id: 1, completed_on: "2026-10-01", expires_on: null, reference: "C-9" }], "snake_case column names, as many exports write them");
});

test("reminders: each person hears about their own courses; administrators get counts only", () => {
  const c = course(1, { name: "CAC" });
  const r = trainingReminders([
    { id: 1, items: [courseStatus(c, [], T)] },
    { id: 2, items: [courseStatus(c, [done(1, "2026-01-05")], T)] },
    { id: 3, items: [courseStatus(c, [done(1, "2026-11-01")], T)] },
  ], [9]);
  assert.deepEqual(r.map((x) => [x.users, x.urgency, x.title]), [
    [[1], "Overdue", "CAC is required for you and no completion is recorded."],
    [[2], "Due soon", "Your CAC expires 2027-01-05."],
    [[9], "Overdue", "Required training: 0 expired and 1 missing completion across the organization, and 1 due within 30 days (AT-2, AT-3)."],
  ]);
  assert.ok(r.every((x) => x.kind === "Training"));
});
