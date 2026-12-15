import "server-only";
// Required training and qualifications (training-core.ts): the courses, each person's completions, and who is due.
// Administrators keep the courses and records; everyone sees their own on the Account page.
import { q } from "./db";
import { audit, type User } from "./auth";
import { csv } from "./table-core";
import {
  audienceOf, kindOf, personTraining, parseImport, AUDIENCES, DEFAULT_MONTHS, MAX_MONTHS, IMPORT_HEAD,
  type Completion, type Course, type CourseStatus, type Person, type Audience,
} from "./training-core";

export * from "./training-core";

export const courses = () => q.all<Course>("SELECT id, name, kind, months_valid, audience, description, active FROM training_courses ORDER BY active DESC, lower(name)");

/** Active accounts with the system roles they hold anywhere (directly or through a unit). */
export async function people(): Promise<(Person & { username: string; display_name: string; email: string | null })[]> {
  const rows = await q.all<{ id: number; username: string; display_name: string; email: string | null; is_admin: number; roles: string | null }>(
    `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, (SELECT string_agg(role, ',') FROM (SELECT DISTINCT e.role FROM effective_roles e WHERE e.user_id = u.id AND e.role <> 'VIEW')) AS roles
     FROM users u WHERE u.active = 1 AND u.external_org IS NULL ORDER BY u.display_name, u.id`);
  return rows.map((r) => ({ ...r, roles: r.roles ? r.roles.split(",") : [] }));
}

const completions = (userId?: number) => userId
  ? q.all<Completion>("SELECT id, user_id, course_id, completed_on, expires_on, reference FROM training_records WHERE user_id = ?", userId)
  : q.all<Completion>("SELECT id, user_id, course_id, completed_on, expires_on, reference FROM training_records");

const today = () => new Date().toISOString().slice(0, 10);

/** One person's required courses and status, for their Account page. */
export async function myTraining(u: User): Promise<CourseStatus[]> {
  const p = (await people()).find((x) => x.id === u.id);
  if (!p) return [];
  return personTraining(p, await courses(), await completions(u.id), today());
}

/** Everyone's required courses and status, for the administrators' page. */
export async function everyonesTraining() {
  const [ps, cs, done] = await Promise.all([people(), courses(), completions()]);
  const byUser = new Map<number, Completion[]>();
  for (const d of done) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d]);
  const t = today();
  return { courses: cs, people: ps.map((p) => ({ ...p, items: personTraining(p, cs, byUser.get(p.id) ?? [], t) })) };
}

/** A person's completions, newest first, for the administrators' page. */
export const historyOf = (userId: number) => q.all<Completion & { course: string; source: string; recorded_at: string; by: string | null }>(
  `SELECT r.id, r.user_id, r.course_id, r.completed_on, r.expires_on, r.reference, r.source, r.recorded_at, c.name AS course, u.display_name AS by
   FROM training_records r JOIN training_courses c ON c.id = r.course_id LEFT JOIN users u ON u.id = r.recorded_by WHERE r.user_id = ? ORDER BY r.completed_on DESC, r.id DESC`, userId);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function saveCourse(a: User, f: { id?: number | undefined; name: string; kind: string; months: number; audience: string[]; description: string; active: boolean }) {
  const name = f.name.trim().slice(0, 200);
  if (!name) throw new Error("Give the course a name.");
  const months = Math.floor(f.months);
  if (!(months >= 0 && months <= MAX_MONTHS)) throw new Error(`Months valid must be 0 (doesn't expire) to ${MAX_MONTHS}.`);
  const aud = f.audience.filter((x): x is Audience => AUDIENCES.some((y) => y.id === x));
  if (!aud.length) throw new Error("Choose who the course is required for.");
  const dupe = await q.get<{ id: number }>("SELECT id FROM training_courses WHERE lower(name) = lower(?)", name);
  if (dupe && dupe.id !== f.id) throw new Error(`There is already a course named ${name}.`);
  const args = [name, kindOf(f.kind), months, JSON.stringify(aud.includes("everyone") ? ["everyone"] : aud), f.description.trim().slice(0, 2000), f.active ? 1 : 0];
  let id = f.id;
  if (id) {
    const r = await q.run("UPDATE training_courses SET name = ?, kind = ?, months_valid = ?, audience = ?, description = ?, active = ? WHERE id = ?", ...args, id);
    if (!Number(r.changes)) throw new Error("Course not found.");
  } else id = (await q.get<{ id: number }>("INSERT INTO training_courses(name, kind, months_valid, audience, description, active) VALUES (?,?,?,?,?,?) RETURNING id", ...args))!.id;
  audit(a, f.id ? "Updated training course" : "Added training course", { entity: "training_course", id, details: { name, kind: kindOf(f.kind), months, audience: aud, active: f.active } });
  return id;
}

export async function deleteCourse(a: User, id: number) {
  const c = await q.get<{ name: string; n: number }>("SELECT name, (SELECT COUNT(*) FROM training_records r WHERE r.course_id = training_courses.id) AS n FROM training_courses WHERE id = ?", id);
  if (!c) throw new Error("Course not found.");
  if (c.n) throw new Error(`${c.name} has ${c.n} completion record${c.n === 1 ? "" : "s"}, which are evidence for AT-4. Clear "Required" to retire it instead.`);
  await q.run("DELETE FROM training_courses WHERE id = ?", id);
  audit(a, "Deleted training course", { entity: "training_course", id, details: { name: c.name } });
}

export async function recordCompletion(a: User, f: { user_id: number; course_id: number; completed_on: string; expires_on: string; reference: string }) {
  const who = await q.get<{ username: string }>("SELECT username FROM users WHERE id = ? AND active = 1", f.user_id);
  if (!who) throw new Error("Choose an active account.");
  const course = await q.get<{ name: string }>("SELECT name FROM training_courses WHERE id = ?", f.course_id);
  if (!course) throw new Error("Choose a course.");
  if (!DATE.test(f.completed_on)) throw new Error("Give the date it was completed.");
  if (f.completed_on > today()) throw new Error("The completion date is in the future.");
  if (f.expires_on && !DATE.test(f.expires_on)) throw new Error("The expiry is not a date.");
  if (f.expires_on && f.expires_on < f.completed_on) throw new Error("It can't expire before it was completed.");
  const id = (await q.get<{ id: number }>("INSERT INTO training_records(user_id, course_id, completed_on, expires_on, reference, source, recorded_by) VALUES (?,?,?,?,?,'manual',?) RETURNING id",
    f.user_id, f.course_id, f.completed_on, f.expires_on || null, f.reference.trim().slice(0, 200), a.id))!.id;
  audit(a, "Recorded training completion", { entity: "user", id: who.username, details: { course: course.name, completed_on: f.completed_on, record: id } });
  return { username: who.username, course: course.name };
}

export async function deleteCompletion(a: User, id: number) {
  const r = await q.get<{ username: string; course: string; completed_on: string }>(
    "SELECT u.username, c.name AS course, r.completed_on FROM training_records r JOIN users u ON u.id = r.user_id JOIN training_courses c ON c.id = r.course_id WHERE r.id = ?", id);
  if (!r) throw new Error("Record not found.");
  await q.run("DELETE FROM training_records WHERE id = ?", id);
  audit(a, "Deleted training completion", { entity: "user", id: r.username, details: { course: r.course, completed_on: r.completed_on } });
}

/** Completions from a spreadsheet; with `checkOnly`, nothing is recorded. A completion already recorded (same person, course and date) is skipped. */
export async function importCompletions(a: User, rows: string[][], checkOnly: boolean): Promise<string> {
  const ps = await q.all<{ id: number; username: string; email: string | null }>("SELECT id, username, email FROM users WHERE active = 1");
  const { ok, problems } = parseImport(rows, await courses(), ps, today());
  let added = 0, dupes = 0;
  if (!checkOnly) {
    await q.tx(async () => {
      for (const r of ok) {
        if (await q.get("SELECT 1 AS x FROM training_records WHERE user_id = ? AND course_id = ? AND completed_on = ?", r.user_id, r.course_id, r.completed_on)) { dupes++; continue; }
        await q.run("INSERT INTO training_records(user_id, course_id, completed_on, expires_on, reference, source, recorded_by) VALUES (?,?,?,?,?,'import',?)", r.user_id, r.course_id, r.completed_on, r.expires_on, r.reference, a.id);
        added++;
      }
    });
    audit(a, "Imported training completions", { details: { rows: rows.length - 1, added, already_recorded: dupes, problems: problems.length } });
  }
  const head = checkOnly ? `${ok.length} row${ok.length === 1 ? "" : "s"} can be recorded.` : `Recorded ${added} completion${added === 1 ? "" : "s"}${dupes ? `; ${dupes} already recorded` : ""}.`;
  return `${head}${problems.length ? ` ${problems.length} not: ${problems.slice(0, 8).join(" ")}${problems.length > 8 ? " …" : ""}` : ""}`;
}

/** Everyone's status on every course required of them, as CSV (AT-4 evidence). */
export async function exportTraining(): Promise<string> {
  const { people: ps } = await everyonesTraining();
  const rows: (string | number)[][] = [["Username", "Name", "Course", "Kind", "Status", "Completed", "Expires", "Roles"]];
  for (const p of ps) for (const s of p.items) rows.push([p.username, p.display_name, s.course.name, s.course.kind, s.status, s.completed_on ?? "", s.expires ?? "", p.roles.join(" ")]);
  return csv(rows);
}
export const IMPORT_TEMPLATE = () => csv([IMPORT_HEAD, ["jane.doe", "", "Cyber Awareness Challenge", "2026-10-01", "", "CERT-12345"]]);

/** For a system's Prepare page: its role holders' required training (names and worst status only). */
export async function systemTraining(systemId: number) {
  const ids = new Set((await q.all<{ user_id: number }>("SELECT DISTINCT user_id FROM effective_roles WHERE system_id = ? AND role <> 'VIEW'", systemId)).map((r) => r.user_id));
  const { people: ps } = await everyonesTraining();
  return ps.filter((p) => ids.has(p.id));
}

export { DEFAULT_MONTHS, audienceOf };
