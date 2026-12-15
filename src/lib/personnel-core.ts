import type { Reminder } from "./reminder-core.ts";
import { isoDate } from "./inventory-core.ts";
// Personnel security (PS-3 screening, PS-6 access agreements): each person's eligibility, investigation and classified
// information nondisclosure agreement, and what that means for the systems they hold a role on. Pure: no database.

export const ELIGIBILITY = ["None", "Confidential", "Secret", "Top Secret"] as const;
export type EligibilityLevel = (typeof ELIGIBILITY)[number];
/** Federal investigative standards tiers. Tier 3 supports Confidential and Secret, Tier 5 supports Top Secret. */
export const INVESTIGATIONS = ["Tier 1", "Tier 2", "Tier 3", "Tier 4", "Tier 5", "Other"] as const;

/**
 * Years after which an investigation was due for periodic reinvestigation before continuous vetting replaced it:
 * 5 for Tier 5, 10 for Tier 3. Enrollment in continuous vetting keeps the investigation current.
 */
/** A record not checked against the system of record (such as DISS) for this long is flagged. */
export const VERIFY_MAX_DAYS = 365;

/** Whether a record was last verified more than VERIFY_MAX_DAYS ago (a date in the future is not stale). */
export const verificationStale = (p: Pick<PersonRecord, "verified_on"> | undefined, today: string) =>
  !!p?.verified_on && p.verified_on <= today && Math.round((Date.parse(today) - Date.parse(p.verified_on)) / 86400000) > VERIFY_MAX_DAYS;

export const REINVESTIGATION_YEARS: Record<string, number> = { "Tier 3": 10, "Tier 5": 5 };

export type PersonRecord = {
  user_id: number;
  eligibility: string;            // one of ELIGIBILITY, or "" when not recorded
  investigation: string;          // one of INVESTIGATIONS, or ""
  investigated_on: string | null; // date the investigation closed
  cv_enrolled: number;            // enrolled in continuous vetting
  nda_signed_on: string | null;   // SF 312, Classified Information Nondisclosure Agreement
  debriefed_on?: string | null;   // security debriefing when access ended (PS-4)
  interim?: number;               // the eligibility is an interim determination, pending final adjudication
  updated_by?: number | null;
  updated_at?: string;
  verified_on: string | null;     // last checked against the system of record (for example DISS)
  verified_in: string;
  notes: string;
};

const RANK: Record<string, number> = { None: 0, Confidential: 1, Secret: 2, "Top Secret": 3 };
const NEEDED: Record<string, number> = { Confidential: 1, Secret: 2, "Top Secret": 3 };

/** The eligibility a system's classification calls for, or null when it calls for none (Unclassified, CUI, not set). */
export const eligibilityNeeded = (classification: string): EligibilityLevel | null =>
  NEEDED[classification] ? (ELIGIBILITY[NEEDED[classification]] as EligibilityLevel) : null;

const addYears = (d: string, y: number) => `${String(Number(d.slice(0, 4)) + y).padStart(4, "0")}${d.slice(4, 10)}`;

/** When the investigation would be out of date, or null when it can't go out of date (enrolled, or no interval known). */
export function investigationDue(p: Pick<PersonRecord, "investigation" | "investigated_on" | "cv_enrolled">): string | null {
  const y = REINVESTIGATION_YEARS[p.investigation];
  if (p.cv_enrolled || !y || !p.investigated_on) return null;
  return addYears(p.investigated_on, y);
}

export type PersonCheck = { tone: "ok" | "warn" | "bad"; problems: string[]; warnings: string[] };

/**
 * What a person's record means for one system. Classified systems need eligibility at or above the classification and
 * a signed SF 312; any recorded investigation should be current. Systems that call for no eligibility only get the
 * record's own consistency checks, so an unclassified system's members aren't flagged for having no record.
 */
export function checkPerson(p: PersonRecord | undefined, classification: string, today: string): PersonCheck {
  const out: PersonCheck = { tone: "ok", problems: [], warnings: [] };
  const need = eligibilityNeeded(classification);
  if (!p) {
    if (need) out.problems.push(`No personnel security record; a ${classification} system needs ${need} eligibility (PS-3).`);
  } else {
    const have = RANK[p.eligibility] ?? NaN, needRank = need ? (RANK[need] ?? NaN) : NaN; // NaN compares false, as undefined did
    if (need) {
      if (!p.eligibility) out.problems.push(`Eligibility not recorded; a ${classification} system needs ${need} (PS-3).`);
      else if (have < needRank) out.problems.push(`${p.eligibility === "None" ? "No eligibility" : `${p.eligibility} eligibility`}; a ${classification} system needs ${need} (PS-3).`);
      if (!p.nda_signed_on) out.problems.push("No SF 312 (Classified Information Nondisclosure Agreement) recorded (PS-6).");
    }
    const due = investigationDue(p);
    if (due && due <= today) out.warnings.push(`${p.investigation} investigation from ${p.investigated_on} was due for reinvestigation on ${due}, and the person is not enrolled in continuous vetting.`);
    if (p.interim && p.eligibility && p.eligibility !== "None")
      out.warnings.push(`Interim ${p.eligibility} eligibility: access rests on it until the final determination; record that when it comes.`);
    if (p.eligibility === "Top Secret" && p.investigation && !["Tier 5", "Other"].includes(p.investigation))
      out.warnings.push(`Top Secret eligibility rests on a Tier 5 investigation; the record shows ${p.investigation}.`);
    if ((p.eligibility === "Secret" || p.eligibility === "Confidential") && (p.investigation === "Tier 1" || p.investigation === "Tier 2"))
      out.warnings.push(`${p.eligibility} eligibility rests on a Tier 3 investigation or higher; the record shows ${p.investigation}.`);
    if (need && have >= needRank && !p.investigation) out.warnings.push("Investigation not recorded.");
    if (p.investigated_on && p.investigated_on > today) out.warnings.push(`Investigation date ${p.investigated_on} is in the future.`);
    if (p.nda_signed_on && p.nda_signed_on > today) out.warnings.push(`SF 312 date ${p.nda_signed_on} is in the future.`);
    // A debriefing ends access to classified information; an SF 312 signed after it starts it again.
    if (need && p.debriefed_on && p.debriefed_on <= today && (!p.nda_signed_on || p.nda_signed_on <= p.debriefed_on))
      out.problems.push(`Debriefed on ${p.debriefed_on}, so access to classified information ended then; remove the role, or record the new SF 312 (PS-4, PS-6).`);
    if (p.debriefed_on && p.debriefed_on > today) out.warnings.push(`Debriefing date ${p.debriefed_on} is in the future.`);
    if (p.verified_on && p.verified_on > today) out.warnings.push(`Verified-on date ${p.verified_on} is in the future.`);
    else if (need && verificationStale(p, today))
      out.warnings.push(`Last verified against the system of record on ${p.verified_on}, over a year ago; check it again (PS-3).`);
  }
  out.tone = out.problems.length ? "bad" : out.warnings.length ? "warn" : "ok";
  return out;
}

/** Normalize a form or import value to one of the allowed values, or "" when it isn't one. */
export const oneOf = <T extends readonly string[]>(list: T, v: string): T[number] | "" =>
  (list.find((x) => x.toLowerCase() === v.trim().toLowerCase()) ?? "") as T[number] | "";

/**
 * What is left to do for a disabled account (PS-4, personnel termination): roles it still holds on systems, and the
 * security debriefing owed by anyone who signed an SF 312.
 */
export function separationProblems(x: { systems: number; units?: number; owns?: { poams: number; certs: number; facilities: number; controls?: number; conditions?: number; findings?: number; evidence?: number; assessments?: number }; nda_signed_on: string | null; debriefed_on: string | null }): string[] {
  const out: string[] = [];
  const o = x.owns, n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;
  const owned = o ? [o.poams && n(o.poams, "open POA&M item", "open POA&M items"), o.controls && n(o.controls, "control", "controls"), o.conditions && n(o.conditions, "open condition of authorization", "open conditions of authorization"),
    o.certs && n(o.certs, "certificate", "certificates"), o.facilities && n(o.facilities, "facility", "facilities"), o.findings && n(o.findings, "open integration finding", "open integration findings"), o.evidence && n(o.evidence, "evidence request to answer", "evidence requests to answer"), o.assessments && n(o.assessments, "assessment to lead", "assessments to lead")].filter(Boolean) as string[] : [];
  if (owned.length) out.push(`Still owns ${owned.join(", ")}; give them a new owner (PS-4).`);
  if (x.systems) out.push(`Still holds roles on ${x.systems} system${x.systems === 1 ? "" : "s"}; remove or reassign them (PS-4).`);
  if (x.units) out.push(`Still holds roles on ${x.units} organization unit${x.units === 1 ? "" : "s"}, which reach every system under them; remove them on the Organization page (PS-4).`);
  if (x.nda_signed_on && !x.debriefed_on) out.push("Signed an SF 312, but no security debriefing is recorded (PS-4).");
  if (x.nda_signed_on && x.debriefed_on && x.debriefed_on < x.nda_signed_on) out.push(`Debriefing date ${x.debriefed_on} is before the SF 312 date ${x.nda_signed_on}.`);
  return out;
}

/**
 * Reminder digest entries for administrators, who keep the personnel records (PS-3, PS-4, PS-6). Counts only, so
 * clearance details never travel by email; the page names the people.
 */
export function personnelReminders(n: { notCleared: number; investigationsDue: number; leavers: number; staleVerifications?: number }): Reminder[] {
  const base = { system_id: 0, system: "Organization", kind: "Personnel" as const, urgency: "Overdue" as const, due: null, roles: ["ADMIN"], path: "/admin/personnel" };
  const out: Reminder[] = [];
  const s = (x: number, one: string, many: string) => (x === 1 ? one : many);
  if (n.notCleared) out.push({ ...base, title: `${n.notCleared} ${s(n.notCleared, "account holds a role on a classified system without", "accounts hold roles on classified systems without")} the eligibility or SF 312 ${s(n.notCleared, "it needs", "they need")} (PS-3, PS-6).` });
  if (n.investigationsDue) out.push({ ...base, title: `${n.investigationsDue} ${s(n.investigationsDue, "investigation is", "investigations are")} past the reinvestigation date without continuous vetting (PS-3).` });
  if (n.staleVerifications) out.push({ ...base, urgency: "Due soon", path: "/admin/personnel?show=stale", title: `${n.staleVerifications} ${s(n.staleVerifications, "record", "records")} for people on classified systems last verified over a year ago (PS-3).` });
  if (n.leavers) out.push({ ...base, path: "/admin/personnel#disabled", title: `${n.leavers} disabled ${s(n.leavers, "account still holds", "accounts still hold")} system roles or ${s(n.leavers, "owes", "owe")} a security debriefing (PS-4).` });
  return out;
}

/* ---------- spreadsheet export and import ---------- */

export const PERSON_CSV_HEAD = ["Username", "Name", "Email", "Eligibility", "Investigation", "Investigation Closed", "Continuous Vetting", "SF 312 Signed", "Security Debriefing", "Verified On", "Verified In", "Notes", "Interim", "Account Active", "DoD ID (EDIPI)", "Roles"];

export function personCsvRow(u: { username: string; display_name: string; email: string | null; active?: number; edipi?: string | null; roles?: string | null }, r: Partial<PersonRecord> | undefined): string[] {
  return [u.username, u.display_name, u.email ?? "", r?.eligibility ?? "", r?.investigation ?? "", r?.investigated_on ?? "", r ? (r.cv_enrolled ? "Yes" : "No") : "",
    r?.nda_signed_on ?? "", r?.debriefed_on ?? "", r?.verified_on ?? "", r?.verified_in ?? "", r?.notes ?? "", r ? (r.interim ? "Yes" : "No") : "", u.active === undefined ? "" : u.active ? "Yes" : "No", u.edipi ?? "", u.roles ?? ""];
}

/** The record fields an import can set, by the column that sets them. */
type Field = "eligibility" | "investigation" | "investigated_on" | "cv_enrolled" | "nda_signed_on" | "debriefed_on" | "verified_on" | "verified_in" | "notes" | "interim";
const COLUMNS: [Field, RegExp][] = [
  ["eligibility", /^(eligibility( level| determination)?|clearance( level)?)$/i],
  ["investigation", /^(investigation( type| tier)?|tier)$/i],
  ["investigated_on", /^(investigation (closed|close date|closed date|date|completed|completion date)|investigated( on)?|closed)$/i],
  ["cv_enrolled", /^(continuous (vetting|evaluation)|(cv|ce)( enrolled)?|enrolled in (cv|ce))$/i],
  ["nda_signed_on", /^(sf[ -]?312( signed| date| signed date)?|nda( signed| date)?|nondisclosure( agreement)?)$/i],
  ["debriefed_on", /^((security )?debrief(ing|ed)?( on| date)?)$/i],
  ["verified_on", /^((last )?verified( on)?)$/i],
  ["verified_in", /^(verified in|source|system of record)$/i],
  ["notes", /^notes?$/i],
  ["interim", /^(interim( eligibility)?)$/i],
];
const DATE_FIELDS: Field[] = ["investigated_on", "nda_signed_on", "debriefed_on", "verified_on"];

/**
 * Eligibility from a spreadsheet's words: the listed values, plus TS and TS/SCI (SCI is an access, the eligibility is
 * Top Secret). "Interim Secret" and the like read as the level; interimOf says whether the cell said interim.
 */
export function eligibilityOf(v: string): string | null {
  const s = v.trim().replace(/^interim\s+/i, "");
  if (!s) return v.trim() ? null : "";
  if (/^ts(\/sci)?$|^top secret\/sci$/i.test(s)) return "Top Secret";
  return oneOf(ELIGIBILITY, s) || null;
}
/**
 * The tiers that replaced the earlier investigation types under the 2012 Federal Investigative Standards: Tier 3 for
 * NACLC and ANACI, Tier 5 for SSBI (and their periodic reinvestigations).
 */
const LEGACY_TIERS: Record<string, string> = { naclc: "Tier 3", anaci: "Tier 3", ssbi: "Tier 5", "ssbi-pr": "Tier 5", ppr: "Tier 5" };
/** Investigation tier from "Tier 3", "T3", "T3R" (a reinvestigation at that tier), or a legacy name such as SSBI. */
export function investigationOf(v: string): string | null {
  const s = v.trim();
  if (!s) return "";
  const legacy = LEGACY_TIERS[s.toLowerCase()];
  if (legacy) return legacy;
  const m = /^(?:tier\s*|t)([1-5])r?$/i.exec(s);
  if (m) return `Tier ${m[1]}`;
  return oneOf(INVESTIGATIONS, s) || null;
}
export const interimOf = (v: string) => /^interim\s+/i.test(v.trim());
const yesNo = (v: string): number | null => (/^(yes|y|true|1|enrolled|x)$/i.test(v.trim()) ? 1 : /^(no|n|false|0|not enrolled|)$/i.test(v.trim()) ? 0 : null);

export type PersonImport = { user_id: number; username: string; fields: Partial<Record<Field, string | number | null>>; nameNote?: string };

/**
 * Read a personnel spreadsheet. Accounts are matched by username, or by email when there is no username column or cell.
 * Only the columns present are applied, and a blank cell in one of them clears that value. Every problem is reported;
 * the caller imports nothing when there are any.
 */
export function parsePersonnel(rows: string[][], users: { id: number; username: string; email: string | null; edipi?: string | null; display_name?: string }[], today: string): { entries: PersonImport[]; errors: string[] } {
  const errors: string[] = [], entries: PersonImport[] = [];
  const ID_HEAD = /^(edipi|dod ?id( \(edipi\))?( number)?)$/i;
  const hi = rows.findIndex((r) => r.some((c) => /^(user ?name|login|account|e-?mail)$/i.test((c ?? "").trim()) || ID_HEAD.test((c ?? "").trim())));
  if (hi < 0) return { entries, errors: ["No header row with a Username, Email or DoD ID column."] };
  const head = (rows[hi] ?? []).map((c) => (c ?? "").trim());
  const ni = head.findIndex((c) => /^(name|full name|display name)$/i.test(c));
  const ui = head.findIndex((c) => /^(user ?name|login|account)$/i.test(c)), ei = head.findIndex((c) => /^e-?mail$/i.test(c)), di = head.findIndex((c) => ID_HEAD.test(c));
  const cols = COLUMNS.map(([f, re]) => [f, head.findIndex((c) => re.test(c))] as const).filter(([, i]) => i >= 0);
  if (!cols.length) return { entries, errors: ["No personnel columns found (such as Eligibility, Investigation, SF 312 Signed)."] };
  // An Interim column decides interim; without one, the eligibility cell does ("Interim Secret").
  const hasInterimCol = cols.some(([f]) => f === "interim");
  // A DoD ID or email that more than one account shares can't say which account a row means.
  const index = (key: (u: (typeof users)[number]) => string) => { const m = new Map<string, (typeof users)[number][]>(); for (const u of users) { const k = key(u); if (k) m.set(k, [...(m.get(k) ?? []), u]); } return m; };
  const byId = index((u) => String(u.edipi ?? "").replace(/\D/g, "")), byEmail = index((u) => (u.email ?? "").trim().toLowerCase());
  const byName = new Map(users.map((u) => [u.username.toLowerCase(), u]));
  const seen = new Set<number>();
  rows.slice(hi + 1).forEach((r, k) => {
    const line = hi + k + 2, cell = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    if (!r.some((c) => (c ?? "").trim())) return;
    // Username first, then DoD ID (security office rosters key on it), then email.
    const name = cell(ui), mail = cell(ei), dodid = cell(di).replace(/\D/g, "");
    const shared = !name && dodid ? byId.get(dodid) ?? [] : !name && !dodid && mail ? byEmail.get(mail.toLowerCase()) ?? [] : [];
    if (shared.length > 1) { errors.push(`Row ${line}: ${shared.length} accounts have ${dodid ? `DoD ID ${dodid}` : `email ${mail}`} (${shared.map((x) => x.username).join(", ")}); give the username.`); return; }
    const u = (name && byName.get(name.toLowerCase())) || shared[0];
    if (!u) { errors.push(`Row ${line}: no account ${name ? `with username ${name}` : dodid ? `with DoD ID ${dodid}` : mail ? `with email ${mail}` : "named"}.`); return; }
    if (seen.has(u.id)) { errors.push(`Row ${line}: ${u.username} appears more than once.`); return; }
    seen.add(u.id);
    const fields: PersonImport["fields"] = {};
    for (const [f, i] of cols) {
      const v = cell(i);
      if (f === "eligibility") {
        const x = eligibilityOf(v);
        if (x === null) errors.push(`Row ${line}: eligibility "${v}" is not one of ${ELIGIBILITY.join(", ")}, or one of them marked Interim.`);
        else { fields.eligibility = x; if (!hasInterimCol) fields.interim = interimOf(v) ? 1 : 0; }
      }
      else if (f === "interim") { const x = yesNo(v); if (x === null) errors.push(`Row ${line}: interim "${v}" is not yes or no.`); else fields.interim = x; }
      else if (f === "investigation") { const x = investigationOf(v); if (x === null) errors.push(`Row ${line}: investigation "${v}" is not Tier 1 to Tier 5 or Other.`); else fields.investigation = x; }
      else if (f === "cv_enrolled") { const x = yesNo(v); if (x === null) errors.push(`Row ${line}: continuous vetting "${v}" is not yes or no.`); else fields.cv_enrolled = x; }
      else if (DATE_FIELDS.includes(f)) {
        let d: string | null = null;
        try { d = isoDate(v); } catch { errors.push(`Row ${line}: "${v}" is not a date.`); continue; }
        if (d && d > today) { errors.push(`Row ${line}: ${d} is in the future.`); continue; }
        fields[f] = d;
      } else fields[f] = v.slice(0, f === "notes" ? 2000 : 100);
    }
    // A Name column that disagrees with the account is worth a look (a wrong username or DoD ID), but isn't an error.
    const sheetName = cell(ni);
    const nameNote = sheetName && u.display_name && sheetName.toLowerCase() !== u.display_name.toLowerCase() ? `row ${line} says "${sheetName}" for ${u.username} (${u.display_name})` : undefined;
    entries.push({ user_id: u.id, username: u.username, fields, ...(nameNote ? { nameNote } : {}) });
  });
  if (!entries.length && !errors.length) errors.push("No rows to import.");
  return { entries, errors };
}

/* ---------- what the records say about a control (counts only: control pages are open to the system's viewers) ---------- */

export const PERSONNEL_CONTROLS = ["ps-3", "ps-4", "ps-5", "ps-6"] as const;
export type PersonnelCounts = { classified: boolean; holders: number; notCleared: number; unscreened: number; noSf312: number; disabledRoles: number };

export function personnelControlLine(control: string, s: PersonnelCounts): string {
  const n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
  switch (control) {
    case "ps-3":
      if (!s.holders) return "No one holds a role on the system yet.";
      return s.classified
        ? `${n(s.holders, "role holder")}; ${s.notCleared} not cleared at the system's level, ${s.unscreened} with no investigation recorded.`
        : `${n(s.holders, "role holder")}; ${s.unscreened} with no investigation (screening) recorded.`;
    case "ps-4": case "ps-5":
      return s.disabledRoles ? `${n(s.disabledRoles, "role")} on the system held by disabled accounts.` : "No disabled account holds a role on the system.";
    case "ps-6":
      if (!s.classified) return "The system is not classified, so SF 312s are not checked here.";
      return s.noSf312 ? `${n(s.noSf312, "role holder")} without a recorded SF 312.` : `Every role holder (${s.holders}) has a recorded SF 312.`;
    default: return "";
  }
}
