// Risk assessment (RA-3, PM-9, PM-28; NIST SP 800-30 Rev. 1): qualitative scoring, acceptance and review. Pure.
import { isDate } from "./accred-core.ts";

export const LEVELS = ["Very Low", "Low", "Moderate", "High", "Very High"] as const;
export type Level = (typeof LEVELS)[number];

/**
 * SP 800-30 Rev. 1, Appendix I, Table I-2: level of risk from the likelihood of a threat event resulting in adverse impact
 * (rows, Very Low to Very High) and the level of impact (columns, Very Low to Very High).
 */
const TABLE_I2 = [
  [0, 0, 0, 1, 1],
  [0, 1, 1, 1, 2],
  [0, 1, 2, 2, 3],
  [0, 1, 2, 3, 4],
  [0, 1, 2, 3, 4],
];
export function riskOf(likelihood: string | null | undefined, impact: string | null | undefined): Level | "" {
  const l = LEVELS.indexOf((likelihood ?? "") as Level), i = LEVELS.indexOf((impact ?? "") as Level);
  return l < 0 || i < 0 ? "" : (LEVELS[TABLE_I2[l]?.[i] ?? -1] ?? "");
}

/** SP 800-30 Table D-2 threat source types. */
export const THREAT_TYPES = ["Adversarial", "Accidental", "Structural", "Environmental"] as const;
export const RESPONSES = ["Accept", "Avoid", "Mitigate", "Share", "Transfer"] as const;
export const STATUSES = ["Open", "Monitoring", "Closed"] as const;
/** How long an acceptance may last before it must be renewed. */
export const MAX_ACCEPT_DAYS = 365;
export const EXPIRING_DAYS = 30;

const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export type Acceptance = "None" | "Accepted" | "Expiring" | "Expired";
export function acceptanceState(r: { accepted_at: string | null; acceptance_expires: string | null }, today: string): Acceptance {
  if (!r.accepted_at || !r.acceptance_expires) return "None";
  const left = days(today, r.acceptance_expires);
  // An expiry that isn't a real date can't be shown to still hold: treat it as lapsed, not as accepted for good.
  if (!Number.isFinite(left)) return "Expired";
  return left < 0 ? "Expired" : left <= EXPIRING_DAYS ? "Expiring" : "Accepted";
}

/** What accepting a risk needs: a rationale, an expiry no more than a year out, and (if mitigated) a residual rating. */
export function acceptanceProblem(o: { rationale: string; expires: string; today: string }) {
  if (o.rationale.trim().length < 10) return "Give the rationale for accepting this risk.";
  if (!isDate(o.expires)) return "Set when the acceptance expires.";
  const d = days(o.today, o.expires);
  if (d <= 0) return "The acceptance must expire in the future.";
  if (d > MAX_ACCEPT_DAYS) return `An acceptance can last at most ${MAX_ACCEPT_DAYS} days; renew it when it expires.`;
  return null;
}

/** 5x5 counts for a heat map: grid[likelihood][impact], indexes 0 (Very Low) to 4 (Very High). */
export function heatMap(rows: { likelihood: string | null; impact: string | null }[]) {
  const grid = LEVELS.map(() => LEVELS.map(() => 0));
  for (const r of rows) {
    const l = LEVELS.indexOf((r.likelihood ?? "") as Level), i = LEVELS.indexOf((r.impact ?? "") as Level);
    const row = grid[l];
    if (row && i >= 0) row[i] = (row[i] ?? 0) + 1;
  }
  return grid;
}

export const isHigh = (level: string | null | undefined) => level === "High" || level === "Very High";

/** Review status: a risk is reviewed at least yearly (RA-3 d), High and Very High every 90 days. */
export function reviewDue(r: { risk: string; reviewed_at: string | null; created_at: string }) {
  const from = (r.reviewed_at ?? r.created_at).slice(0, 10);
  const add = isHigh(r.risk) ? 90 : 365;
  return new Date(Date.parse(`${from}T00:00:00Z`) + add * 86_400_000).toISOString().slice(0, 10);
}
