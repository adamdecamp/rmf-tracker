// Security and privacy training records (AT-2, AT-3, AT-4) and workforce qualifications (DoD 8140): the courses the
// organization requires, who each applies to, each person's completions, and whether each person is current. Pure: no
// database.
import type { Reminder } from "./reminder-core.ts";
import { cellDate } from "./xlsx-read-core.ts";

/** What a course is, and the control its completion records are evidence for. */
export const KINDS = [
  { id: "Awareness", control: "at-2", note: "Security and privacy literacy, such as the DoD Cyber Awareness Challenge" },
  { id: "Insider threat", control: "at-2.2", note: "Recognizing and reporting insider threat" },
  { id: "Social engineering", control: "at-2.3", note: "Phishing and social engineering" },
  { id: "Role-based", control: "at-3", note: "Training for a security or privacy role, before access and when the role changes" },
  { id: "Privacy", control: "at-3.5", note: "Handling personally identifiable information" },
  { id: "Qualification", control: "at-3", note: "A certification or qualification a work role needs (DoD 8140), such as Security+ or CISSP" },
  { id: "Other", control: "at-2", note: "Any other required training" },
] as const;
export type Kind = (typeof KINDS)[number]["id"];
export const kindOf = (v: string): Kind => (KINDS.some((k) => k.id === v) ? (v as Kind) : "Other");
export const controlOf = (kind: string) => KINDS.find((k) => k.id === kind)?.control ?? "at-2";

/**
 * Who a course applies to: everyone with an active account, administrators (privileged users), or the holders of a
 * system role anywhere (a role on any system, given directly or through an organization unit).
 */
export const AUDIENCES = [
  { id: "everyone", label: "Everyone" },
  { id: "admins", label: "Administrators" },
  { id: "AO", label: "Authorizing officials" }, { id: "AODR", label: "AO designated representatives" }, { id: "SO", label: "System owners" },
  { id: "ISSM", label: "ISSMs" }, { id: "ISSO", label: "ISSOs" }, { id: "SCA", label: "Control assessors" },
  { id: "CCP", label: "Common control providers" }, { id: "PO", label: "Privacy officers" },
] as const;
export type Audience = (typeof AUDIENCES)[number]["id"];
export const audienceOf = (raw: unknown): Audience[] => {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { v = []; } }
  return Array.isArray(v) ? v.filter((x): x is Audience => AUDIENCES.some((a) => a.id === x)) : [];
};
export const audienceText = (a: Audience[]) => (a.includes("everyone") ? "Everyone" : a.map((x) => AUDIENCES.find((y) => y.id === x)?.label ?? x).join(", ") || "Nobody yet");

/** Months a completion stays current when none is given: the yearly cycle AT-2 and AT-3 usually set. 0 means it doesn't expire. */
export const DEFAULT_MONTHS = 12;
export const MAX_MONTHS = 120;
/** A completion this many days from expiring is "Due soon". */
export const DUE_SOON_DAYS = 30;

export type Course = { id: number; name: string; kind: string; months_valid: number; audience: string; description: string; active: number };
export type Completion = { id: number; user_id: number; course_id: number; completed_on: string; expires_on: string | null; reference: string };
export type Person = { id: number; is_admin: number; roles: string[] };

export function addMonths(date: string, months: number): string {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  // Keep the day, or the month's last day when it is shorter (Jan 31 + 1 month is Feb 28 or 29).
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

/** When a completion stops being current: its own expiry if one was recorded, otherwise completed + the course's months. Null: never. */
export const expiryOf = (c: Pick<Completion, "completed_on" | "expires_on">, course: Pick<Course, "months_valid">) =>
  c.expires_on || (course.months_valid > 0 ? addMonths(c.completed_on, course.months_valid) : null);

export const applies = (course: Pick<Course, "audience" | "active">, p: Person) => {
  if (!course.active) return false;
  const a = audienceOf(course.audience);
  return a.includes("everyone") || (a.includes("admins") && !!p.is_admin) || p.roles.some((r) => a.includes(r as Audience));
};

export type Status = "Current" | "Due soon" | "Expired" | "Missing";
export const STATUS_TONE: Record<Status, string> = { Current: "ok", "Due soon": "warn", Expired: "bad", Missing: "bad" };
const RANK: Record<Status, number> = { Current: 0, "Due soon": 1, Missing: 2, Expired: 3 };
export const worst = (s: Status[]): Status => s.reduce<Status>((a, b) => (RANK[b] > RANK[a] ? b : a), "Current");

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type CourseStatus = { course: Course; status: Status; completed_on: string | null; expires: string | null };

/** The latest completion of a course decides; completions dated in the future don't count yet. */
export function courseStatus(course: Course, done: Completion[], today: string): CourseStatus {
  const latest = done.filter((c) => c.course_id === course.id && c.completed_on <= today).sort((a, b) => b.completed_on.localeCompare(a.completed_on) || b.id - a.id)[0];
  if (!latest) return { course, status: "Missing", completed_on: null, expires: null };
  const exp = expiryOf(latest, course);
  const status: Status = exp === null ? "Current" : exp < today ? "Expired" : daysBetween(today, exp) <= DUE_SOON_DAYS ? "Due soon" : "Current";
  return { course, status, completed_on: latest.completed_on, expires: exp };
}

/** A person's required courses and where they stand on each, worst first. */
export function personTraining(p: Person, courses: Course[], done: Completion[], today: string): CourseStatus[] {
  return courses.filter((c) => applies(c, p)).map((c) => courseStatus(c, done.filter((d) => d.user_id === p.id), today))
    .sort((a, b) => RANK[b.status] - RANK[a.status] || a.course.name.localeCompare(b.course.name));
}

/* ---------- import ---------- */

export const IMPORT_HEAD = ["Username", "Email", "Course", "Completed", "Expires", "Reference"];
export type ImportPerson = { id: number; username: string; email: string | null };
export type ImportRow = { user_id: number; course_id: number; completed_on: string; expires_on: string | null; reference: string };

/**
 * Completions from a training system's export: a row names a person (username or email) and a course (its name in
 * RAMP), with the completion date and, optionally, an expiry and a certificate number. Returns the rows that can be
 * recorded and, for each that can't, why (by spreadsheet row number).
 */
export function parseImport(rows: string[][], courses: Pick<Course, "id" | "name">[], people: ImportPerson[], today: string): { ok: ImportRow[]; problems: string[] } {
  const head = (rows[0] ?? []).map((c) => (c ?? "").trim().toLowerCase().replace(/_+/g, " ")); // "completed_on" as well as "Completed on"
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const ui = col(/^(user ?name|login|account)$/), ei = col(/e-?mail/), ci = col(/^(course|training|course name|title|qualification|certification)$/);
  const di = col(/^(completed|completion( date)?|date completed|completed on|date)$/), xi = col(/^(expires|expiry|expiration( date)?|valid until|expires on)$/), ri = col(/^(reference|certificate|certificate (number|no\.?)|cert(ificate)? id)$/);
  if ((ui < 0 && ei < 0) || ci < 0 || di < 0) throw new Error("The first row must name the columns: Username or Email, Course and Completed (Expires and Reference are optional).");
  const byName = new Map(people.map((p) => [p.username.toLowerCase(), p]));
  const byEmail = new Map(people.filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p]));
  const byCourse = new Map(courses.map((c) => [c.name.trim().toLowerCase(), c]));
  const ok: ImportRow[] = [], problems: string[] = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, cell = (k: number) => (k >= 0 ? (r[k] ?? "").trim() : "");
    if (!r.some((c) => (c ?? "").trim())) return;
    const who = (cell(ui) && byName.get(cell(ui).toLowerCase())) || (cell(ei) && byEmail.get(cell(ei).toLowerCase())) || null;
    if (!who) { problems.push(`Row ${line}: no active account for ${cell(ui) || cell(ei) || "(blank)"}.`); return; }
    const course = byCourse.get(cell(ci).toLowerCase());
    if (!course) { problems.push(`Row ${line}: no course named "${cell(ci)}". Add it first, or use its name as RAMP has it.`); return; }
    const done = cellDate(cell(di));
    if (!done) { problems.push(`Row ${line}: "${cell(di)}" is not a date.`); return; }
    if (done > today) { problems.push(`Row ${line}: completed ${done} is in the future.`); return; }
    const exp = cell(xi) ? cellDate(cell(xi)) : null;
    if (cell(xi) && !exp) { problems.push(`Row ${line}: "${cell(xi)}" is not a date.`); return; }
    if (exp && exp < done) { problems.push(`Row ${line}: it expires before it was completed.`); return; }
    ok.push({ user_id: who.id, course_id: course.id, completed_on: done, expires_on: exp, reference: cell(ri).slice(0, 200) });
  });
  return { ok, problems };
}

/* ---------- reminders ---------- */

/**
 * Reminder digest entries: each person hears about their own courses that are expired, missing or due soon, and
 * administrators get the counts. Course names only; never anyone else's status by email.
 */
export function trainingReminders(people: { id: number; items: CourseStatus[] }[], admins: number[]): Reminder[] {
  const out: Reminder[] = [];
  const base = { system_id: 0, system: "Organization", kind: "Training" as const, path: "/account#training", roles: [] as string[] };
  let expired = 0, missing = 0, soon = 0;
  for (const p of people) {
    for (const s of p.items) {
      if (s.status === "Current") continue;
      if (s.status === "Expired") expired++; else if (s.status === "Missing") missing++; else soon++;
      out.push({ ...base, users: [p.id], urgency: s.status === "Due soon" ? "Due soon" : "Overdue", due: s.expires,
        title: s.status === "Missing" ? `${s.course.name} is required for you and no completion is recorded.` : s.status === "Expired" ? `Your ${s.course.name} expired ${s.expires}.` : `Your ${s.course.name} expires ${s.expires}.` });
    }
  }
  if (admins.length && (expired || missing)) out.push({ ...base, path: "/admin/training?show=attention", users: admins, urgency: "Overdue", due: null,
    title: `Required training: ${expired} expired and ${missing} missing completion${expired + missing === 1 ? "" : "s"} across the organization${soon ? `, and ${soon} due within ${DUE_SOON_DAYS} days` : ""} (AT-2, AT-3).` });
  return out;
}
