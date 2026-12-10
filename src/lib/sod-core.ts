// Separation of duties (AC-5): who may act on a review stage, and which POA&M closures need a second person. Pure.

export const CLOSURE_SCOPES = ["off", "high", "all"] as const;
export type ClosureScope = (typeof CLOSURE_SCOPES)[number];
export const CLOSED_STATUSES = ["Completed", "Closed"] as const;
export const VALIDATOR_ROLES = ["ISSM", "SCA"] as const;

export const isClosed = (status: string | null | undefined) => (CLOSED_STATUSES as readonly string[]).includes(status ?? "");

/** Whether closing a POA&M item of this severity needs validation by a second person. */
export function closureNeedsValidation(severity: string | null | undefined, scope: ClosureScope) {
  if (scope === "all") return true;
  if (scope === "high") return /^(High|Very High)$/i.test((severity ?? "").trim());
  return false;
}

/**
 * Whether saving an edit that closes a POA&M item needs validation: the item was open and either its severity before the
 * edit or the one being saved is in scope. Checking only the new severity let a High item be lowered to Low and closed in
 * the same save, with no second person (AC-5).
 */
export function editClosureNeedsValidation(o: { beforeStatus: string | null | undefined; beforeSeverity: string | null | undefined; status: string; severity: string }, scope: ClosureScope) {
  if (!isClosed(o.status) || isClosed(o.beforeStatus)) return false;
  return closureNeedsValidation(o.severity, scope) || closureNeedsValidation(o.beforeSeverity, scope);
}

/** Who may lower the severity of an item in scope: the ISSM at the minimum, or the AO above them. */
export const DOWNGRADE_ROLES = ["ISSM", "AO"] as const;
const RANK = ["very low", "low", "moderate", "high", "very high"];
const rank = (v: string | null | undefined) => RANK.indexOf((v ?? "").trim().toLowerCase());

/**
 * Whether an edit lowers the severity of an item whose current severity is in the closure scope. Lowering it in one
 * save and closing it in the next would skip validation, so the ISSM (or AO) makes that call, not any editor (AC-5).
 */
export function downgradeNeedsIssm(beforeSeverity: string | null | undefined, severity: string, scope: ClosureScope) {
  const was = rank(beforeSeverity), now = rank(severity);
  return was >= 0 && now >= 0 && now < was && closureNeedsValidation(beforeSeverity, scope);
}

/** Normalize a stored scope; validation of High and Very High closures is the default. */
export const closureScope = (v: string | undefined): ClosureScope => ((CLOSURE_SCOPES as readonly string[]).includes(v ?? "") ? (v as ClosureScope) : "high");

/**
 * Whether this user may act on the current stage of a review. With separation of duties on, the person who submitted a
 * review cannot approve or return it, and one person cannot approve two stages of the same review.
 */
export function reviewActionProblem(o: { enforced: boolean; userId: number; submittedBy: number | null; approvedBy: number[] }) {
  if (!o.enforced) return null;
  if (o.submittedBy === o.userId) return "You submitted this review, so another person must act on it (separation of duties, AC-5).";
  if (o.approvedBy.includes(o.userId)) return "You approved an earlier stage of this review, so a different person must act on this stage (separation of duties, AC-5).";
  return null;
}

/** Whether this user may validate (approve or reject) a closure request. */
export function closureDecisionProblem(o: { userId: number; requestedBy: number; hasValidatorRole: boolean }) {
  if (o.userId === o.requestedBy) return "You requested this closure, so another person must validate it (separation of duties, AC-5).";
  if (!o.hasValidatorRole) return `Only the ISSM or SCA for this system can validate a closure.`;
  return null;
}
