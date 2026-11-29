// Contracts and the CMMC status they require (32 CFR 170.15(b), 170.16(b), 170.17(b), 170.18(b)): before award, every
// information system in the CMMC Assessment Scope needs the status (Final or Conditional) and a submitted affirmation.
// Pure: the server supplies each linked system's standing and dates.
import type { Standing } from "./frameworks-core.ts";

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
