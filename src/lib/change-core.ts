// Configuration change control (CM-3, CM-4; RMF task M-1): stages, who may decide, and separation of duties. Pure.
import { isOneOf } from "./guards-core.ts";
import { controlKey } from "./crm-core.ts";

export const STAGES = ["Proposed", "Analyzed", "Approved", "Rejected", "Implemented", "Verified"] as const;
export type Stage = (typeof STAGES)[number];
export const IMPACTS = ["None", "Low", "Moderate", "High"] as const;
/** Days an emergency change may run before the board approves it after the fact. */
export const EMERGENCY_DAYS = 5;

export type Change = {
  status: string; security_impact: string; analysis: string; reauth_required: number; emergency: number;
  requested_by: number | null; analyzed_by: number | null; implemented_at: string | null; decided_at: string | null;
};

/** High-impact changes and changes that need reauthorization go to the AO; the rest to the change board (ISSM or SO). */
export const needsAo = (c: Pick<Change, "security_impact" | "reauth_required">) => c.security_impact === "High" || !!c.reauth_required;
export const deciderRoles = (c: Pick<Change, "security_impact" | "reauth_required">) => (needsAo(c) ? (["AO", "AODR"] as const) : (["ISSM", "SO"] as const));

/** Bare control IDs named in an "affected controls" field ("CM-2, SC-7(4); ac-2"). */
export function affectedControls(text: string) {
  return [...new Set(text.split(/[,;\n]+/).map((t) => controlKey(t)).filter((x): x is string => !!x))];
}

export function analysisProblem(a: { security_impact: string; analysis: string }) {
  if (!isOneOf(IMPACTS, a.security_impact)) return "Choose the security impact.";
  if (a.analysis.trim().length < 20) return "Write the security impact analysis: what the change affects and how (CM-4).";
  return null;
}

/** Whether this user may approve or reject the change. */
export function decisionProblem(c: Change, userId: number, hasRole: boolean, sodEnforced: boolean) {
  if (c.status !== "Analyzed" && !(c.emergency && c.status === "Implemented" && !c.decided_at)) return "Only an analyzed change (or an emergency change awaiting approval after the fact) can be decided.";
  if (!hasRole) return needsAo(c) ? "This change has High impact or needs reauthorization, so the AO or AODR decides it." : "The ISSM or system owner decides changes (change control board).";
  if (sodEnforced && c.requested_by === userId) return "You requested this change, so another person must decide it (separation of duties, AC-5).";
  if (sodEnforced && c.analyzed_by === userId) return "You wrote the impact analysis, so another person must decide it (separation of duties, AC-5).";
  return null;
}

/** Whether the change may be marked implemented now. Emergency changes may go ahead before approval. */
export function implementProblem(c: Change) {
  if (c.status === "Approved") return null;
  if (c.emergency && (c.status === "Proposed" || c.status === "Analyzed")) return null;
  return "Only an approved change (or an emergency change) can be implemented.";
}

/** An emergency change implemented without approval, past its window. */
export function emergencyOverdue(c: Change, today: string) {
  if (!c.emergency || c.decided_at || !c.implemented_at) return false;
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${c.implemented_at.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
  return days > EMERGENCY_DAYS;
}

/** What the change needs next, for the change log. */
export function nextStep(c: Change) {
  if (c.status === "Proposed") return c.emergency ? "Analyze (emergency: may be implemented now)" : "Security impact analysis";
  if (c.status === "Analyzed") return needsAo(c) ? "AO decision" : "Change board decision";
  if (c.status === "Approved") return "Implement";
  if (c.status === "Implemented") return c.emergency && !c.decided_at ? (needsAo(c) ? "AO approval after the fact" : "Board approval after the fact") : "Verify the controls";
  return "";
}
