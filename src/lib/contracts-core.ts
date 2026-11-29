// Contracts and the CMMC status they require (32 CFR 170.15(b), 170.16(b), 170.17(b), 170.18(b)): before award, every
// information system in the CMMC Assessment Scope needs the status (Final or Conditional) and a submitted affirmation.
// Pure: the server supplies each linked system's standing and dates.
import { SATISFIED_BY, target, addDays, addYears, type Standing } from "./frameworks-core.ts";
import type { Reminder } from "./reminder-core.ts";

export const HANDLES = ["FCI", "CUI"] as const;

export type ContractSystem = { system_id: number; system: string; standing: Standing | null; affirmDue: string | null; validUntil: string | null; closeoutDue: string | null };
export type Eligibility = {
  state: "Eligible" | "Not eligible" | "No systems" | "No CMMC level";
  problems: string[];
  warnings: string[];
};

/**
 * Whether the systems linked to a contract meet its CMMC level on `today`. Not eligible when a system lacks a current Final
 * or Conditional status or its affirmation is due. Warned when a status or a Conditional closeout would lapse before the
 * contract ends, so the reassessment can be planned within the period of performance.
 */
export function eligibility(c: { target: string | null; ends_on: string | null }, systems: ContractSystem[], today: string): Eligibility {
  const e: Eligibility = { state: "Eligible", problems: [], warnings: [] };
  if (!c.target) { e.state = "No CMMC level"; return e; }
  if (!systems.length) { e.state = "No systems"; e.problems.push("No information system is linked to the contract."); return e; }
  for (const s of systems) {
    const st = s.standing;
    if (!st || (st.state !== "Met" && st.state !== "Conditional")) e.problems.push(`${s.system}: ${st ? `${st.state.toLowerCase()}. ${st.detail}` : "no status recorded."}`);
    else if (s.affirmDue && s.affirmDue <= today) e.problems.push(`${s.system}: an affirmation is due (${s.affirmDue}); eligibility needs a current affirmation in SPRS.`);
    if (c.ends_on && s.validUntil && s.validUntil < c.ends_on) e.warnings.push(`${s.system}: status runs to ${s.validUntil}, before the contract ends ${c.ends_on}; reassess within the period of performance.`);
    if (s.closeoutDue && (!c.ends_on || s.closeoutDue < c.ends_on)) e.warnings.push(`${s.system}: Conditional status must be closed out by ${s.closeoutDue}, or it expires.`);
  }
  if (e.problems.length) e.state = "Not eligible";
  return e;
}

/** A contract is active from its start (if any) through its end (if any). */
export const isActive = (c: { starts_on: string | null; ends_on: string | null }, today: string) => (!c.starts_on || c.starts_on <= today) && (!c.ends_on || c.ends_on >= today);

/* ---------------- subcontractors (32 CFR 170.23) ---------------- */

export type Sub = {
  id: number; contract_id: number; name: string; cage: string; handles: string; required: string; status: string; conditional: number; status_date: string | null;
  uid: string; affirmed_on: string | null; verified_on: string | null; poc: string; notes: string;
};
export type SubState = "Meets" | "Not met" | "Expired" | "Affirmation due" | "Not required" | "Unknown";
export type SubStanding = { required: string | null; state: SubState; tone: "ok" | "warn" | "bad" | ""; detail: string; validUntil: string | null };

/**
 * The CMMC status a subcontractor needs under 32 CFR 170.23(a): Level 1 (Self) when it handles only FCI; for CUI, at least
 * Level 2 (Self), or Level 2 (C3PAO) when the prime contract requires Level 2 (C3PAO) or Level 3 (DIBCAC). Null when the prime
 * contract has no CMMC requirement or what the subcontractor handles is not recorded.
 */
export function subRequirement(primeTarget: string | null, handles: string): string | null {
  if (!primeTarget) return null;
  if (handles === "FCI") return "cmmc-l1";
  if (handles === "CUI") return primeTarget === "cmmc-l2-c3pao" || primeTarget === "cmmc-l3" ? "cmmc-l2-c3pao" : "cmmc-l2-self";
  return null;
}

/**
 * Whether a subcontractor's recorded CMMC status meets what the subcontract needs on `today`: the status (or a higher one),
 * not expired (Level 1 lasts a year and Levels 2 and 3 three; a Conditional status lasts 180 days), and an affirmation within
 * the last year (32 CFR 170.22). A required status set on the record (DoD guidance for the subcontract, 170.23(b)) is used
 * instead of the 170.23(a) default.
 */
export function subStanding(s: Sub, primeTarget: string | null, today: string): SubStanding {
  const required = s.required || subRequirement(primeTarget, s.handles);
  const label = (id: string) => target(id)?.label ?? id;
  if (!required) return primeTarget
    ? { required, state: "Unknown", tone: "warn", detail: "Record whether it handles FCI or CUI to know the status it needs.", validUntil: null }
    : { required, state: "Not required", tone: "", detail: "The prime contract has no CMMC requirement.", validUntil: null };
  if (!s.status) return { required, state: "Not met", tone: "bad", detail: `No CMMC status recorded; needs ${label(required)}.`, validUntil: null };
  if (!(SATISFIED_BY[required] ?? [required]).includes(s.status)) return { required, state: "Not met", tone: "bad", detail: `Has ${label(s.status)}; needs ${label(required)} (32 CFR 170.23).`, validUntil: null };
  const t = target(s.status)!;
  if (!s.status_date) return { required, state: "Unknown", tone: "warn", detail: `${label(s.status)} recorded without its status date.`, validUntil: null };
  const validUntil = s.conditional ? addDays(s.status_date, 180) : addYears(s.status_date, t.years ?? 1);
  if (validUntil < today) return { required, state: "Expired", tone: "bad", detail: s.conditional ? `Conditional ${label(s.status)} expired ${validUntil}; the POA&M was due for closeout within 180 days.` : `${label(s.status)} expired ${validUntil}.`, validUntil };
  const affirmed = [s.affirmed_on, s.status_date].filter(Boolean).sort().pop()!;
  const affirmDue = addYears(affirmed, 1);
  if (affirmDue < today) return { required, state: "Affirmation due", tone: "bad", detail: `Last affirmation ${affirmed}; an affirmation was due ${affirmDue} (32 CFR 170.22).`, validUntil };
  return { required, state: "Meets", tone: "ok", detail: `${s.conditional ? "Conditional " : ""}${label(s.status)} since ${s.status_date}, valid until ${validUntil}; next affirmation by ${affirmDue}.`, validUntil };
}

/** Reminders for subcontractors on active contracts that do not meet the flow-down, for administrators. */
export function subReminders(rows: { number: string; contract_id: number; sub: Sub; st: SubStanding; active: boolean }[]): Reminder[] {
  return rows.filter((r) => r.active && ["Not met", "Expired", "Affirmation due"].includes(r.st.state)).map((r) => ({
    system_id: 0, system: "Organization", kind: "CMMC" as const, urgency: "Overdue" as const, due: null, path: `/compliance/contracts#c${r.contract_id}`, roles: ["ADMIN"],
    title: `Subcontractor ${r.sub.name} on ${r.number}: ${r.st.state.toLowerCase()}. ${r.st.detail}`,
  }));
}
