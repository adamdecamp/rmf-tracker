// Authorization decision document (RMF task R-4; DoDI 8510.01): the facts as they stood on the decision date. Pure.
import crypto from "node:crypto";

export const DECISION_NAMES: Record<string, string> = {
  "ATO": "Authorization to Operate (ATO)",
  "ATO with Conditions": "Authorization to Operate with Conditions",
  "IATT": "Interim Authorization to Test (IATT)",
  "DATO": "Denial of Authorization to Operate (DATO)",
};

const SEV = ["Very High", "High", "Moderate", "Low", "Very Low"] as const;
const day = (t: string | null | undefined) => (t ?? "").slice(0, 10);

/** POA&M items open on the decision date, by severity, reconstructed from opening and completion dates. */
export function poamAt(items: { severity: string; created_at: string; completed_at: string | null }[], date: string) {
  const open = items.filter((p) => day(p.created_at) <= date && (!p.completed_at || day(p.completed_at) > date));
  const by = Object.fromEntries(SEV.map((s) => [s, open.filter((p) => p.severity === s).length])) as Record<(typeof SEV)[number], number>;
  return { total: open.length, by };
}

/** Risk acceptances in force on the decision date. */
export function acceptedAt<T extends { accepted_at: string | null; acceptance_expires: string | null }>(risks: T[], date: string) {
  return risks.filter((r) => r.accepted_at && day(r.accepted_at) <= date && (!r.acceptance_expires || r.acceptance_expires >= date));
}

/** Days from `today` to the termination date (negative once expired). */
export function validity(termination: string | null, today: string) {
  if (!termination) return { state: "No termination date" as const, days: null };
  const d = Math.round((Date.parse(`${termination}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return { state: d < 0 ? ("Expired" as const) : ("In force" as const), days: d };
}

export type DecisionRecord = { id: number; system_id: number; decision: string; risk_level: string; decision_date: string; termination_date: string | null; conditions: string; rationale: string; decided_by: number | null };

/** Stable fingerprint of what the AO decided, so a printed copy can be checked against the record. */
export function fingerprint(r: DecisionRecord) {
  const canon = JSON.stringify([r.id, r.system_id, r.decision, r.risk_level, r.decision_date, r.termination_date, r.conditions.replace(/\r\n/g, "\n").trim(), r.rationale.replace(/\r\n/g, "\n").trim(), r.decided_by]);
  return crypto.createHash("sha256").update(canon).digest("hex");
}

/** Conditions as a numbered list: one per line, or split on "1." "2)" style numbering. */
export function conditionList(text: string) {
  const t = text.replace(/\r\n/g, "\n").trim();
  if (!t) return [];
  const numbered = t.split(/\n?\s*(?:^|\n)\s*\(?\d{1,2}[.)]\s+/m).map((s) => s.trim()).filter(Boolean);
  if (numbered.length > 1) return numbered;
  return t.split(/\n+/).map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
}
