import type { Reminder } from "./reminder-core.ts";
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
export const REINVESTIGATION_YEARS: Record<string, number> = { "Tier 3": 10, "Tier 5": 5 };

export type PersonRecord = {
  user_id: number;
  eligibility: string;            // one of ELIGIBILITY, or "" when not recorded
  investigation: string;          // one of INVESTIGATIONS, or ""
  investigated_on: string | null; // date the investigation closed
  cv_enrolled: number;            // enrolled in continuous vetting
  nda_signed_on: string | null;   // SF 312, Classified Information Nondisclosure Agreement
  debriefed_on?: string | null;   // security debriefing when access ended (PS-4)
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
    const have = RANK[p.eligibility];
    if (need) {
      if (!p.eligibility) out.problems.push(`Eligibility not recorded; a ${classification} system needs ${need} (PS-3).`);
      else if (have < RANK[need]) out.problems.push(`${p.eligibility === "None" ? "No eligibility" : `${p.eligibility} eligibility`}; a ${classification} system needs ${need} (PS-3).`);
      if (!p.nda_signed_on) out.problems.push("No SF 312 (Classified Information Nondisclosure Agreement) recorded (PS-6).");
    }
    const due = investigationDue(p);
    if (due && due <= today) out.warnings.push(`${p.investigation} investigation from ${p.investigated_on} was due for reinvestigation on ${due}, and the person is not enrolled in continuous vetting.`);
    if (p.eligibility === "Top Secret" && p.investigation && !["Tier 5", "Other"].includes(p.investigation))
      out.warnings.push(`Top Secret eligibility rests on a Tier 5 investigation; the record shows ${p.investigation}.`);
    if ((p.eligibility === "Secret" || p.eligibility === "Confidential") && (p.investigation === "Tier 1" || p.investigation === "Tier 2"))
      out.warnings.push(`${p.eligibility} eligibility rests on a Tier 3 investigation or higher; the record shows ${p.investigation}.`);
    if (need && have >= RANK[need] && !p.investigation) out.warnings.push("Investigation not recorded.");
    if (p.investigated_on && p.investigated_on > today) out.warnings.push(`Investigation date ${p.investigated_on} is in the future.`);
    if (p.nda_signed_on && p.nda_signed_on > today) out.warnings.push(`SF 312 date ${p.nda_signed_on} is in the future.`);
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
export function separationProblems(x: { systems: number; nda_signed_on: string | null; debriefed_on: string | null }): string[] {
  const out: string[] = [];
  if (x.systems) out.push(`Still holds roles on ${x.systems} system${x.systems === 1 ? "" : "s"}; remove or reassign them (PS-4).`);
  if (x.nda_signed_on && !x.debriefed_on) out.push("Signed an SF 312, but no security debriefing is recorded (PS-4).");
  if (x.nda_signed_on && x.debriefed_on && x.debriefed_on < x.nda_signed_on) out.push(`Debriefing date ${x.debriefed_on} is before the SF 312 date ${x.nda_signed_on}.`);
  return out;
}

/**
 * Reminder digest entries for administrators, who keep the personnel records (PS-3, PS-4, PS-6). Counts only, so
 * clearance details never travel by email; the page names the people.
 */
export function personnelReminders(n: { notCleared: number; investigationsDue: number; leavers: number }): Reminder[] {
  const base = { system_id: 0, system: "Organization", kind: "Personnel" as const, urgency: "Overdue" as const, due: null, roles: ["ADMIN"], path: "/admin/personnel" };
  const out: Reminder[] = [];
  const s = (x: number, one: string, many: string) => (x === 1 ? one : many);
  if (n.notCleared) out.push({ ...base, title: `${n.notCleared} ${s(n.notCleared, "account holds a role on a classified system without", "accounts hold roles on classified systems without")} the eligibility or SF 312 ${s(n.notCleared, "it needs", "they need")} (PS-3, PS-6).` });
  if (n.investigationsDue) out.push({ ...base, title: `${n.investigationsDue} ${s(n.investigationsDue, "investigation is", "investigations are")} past the reinvestigation date without continuous vetting (PS-3).` });
  if (n.leavers) out.push({ ...base, path: "/admin/personnel#disabled", title: `${n.leavers} disabled ${s(n.leavers, "account still holds", "accounts still hold")} system roles or ${s(n.leavers, "owes", "owe")} a security debriefing (PS-4).` });
  return out;
}
