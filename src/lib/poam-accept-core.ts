// POA&M risk acceptance expiry: an AO's acceptance of a weakness lasts at most a year, as for the risk register (RA-3,
// PM-9), and is then renewed or the weakness remediated. Pure: dates are ISO days compared as UTC.
import { MAX_ACCEPT_DAYS, EXPIRING_DAYS } from "./risk-core.ts";
import type { Reminder } from "./reminder-core.ts";

export { MAX_ACCEPT_DAYS, EXPIRING_DAYS };
export type PoamAcceptance = "Accepted" | "Expiring" | "Expired" | "No expiry";

const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

/** Where a risk-accepted item's acceptance stands on a day; null for items not risk accepted. */
export function poamAcceptance(i: { status: string; acceptance_expires?: string | null }, today: string): PoamAcceptance | null {
  if (i.status !== "Risk Accepted") return null;
  if (!i.acceptance_expires) return "No expiry";
  const left = days(today, i.acceptance_expires);
  return left < 0 ? "Expired" : left <= EXPIRING_DAYS ? "Expiring" : "Accepted";
}

/** Expired, expiring within 30 days, or accepted with no expiry date: the AO has something to do. */
export const acceptanceNeedsAction = (s: PoamAcceptance | null) => s === "Expired" || s === "Expiring" || s === "No expiry";
export const acceptanceTone = (s: PoamAcceptance) => (s === "Accepted" ? "ok" : s === "Expiring" ? "warn" : "bad");
export const acceptanceLabel = (s: PoamAcceptance) => (s === "Accepted" ? "Acceptance current" : s === "No expiry" ? "Acceptance has no expiry" : `Acceptance ${s.toLowerCase()}`);

/** What a new or renewed acceptance's expiry needs: a day in the future, no more than a year out. */
export function acceptanceExpiryProblem(expires: string | null, today: string): string | null {
  if (!expires) return `Set when the risk acceptance expires (at most ${MAX_ACCEPT_DAYS} days out).`;
  const d = days(today, expires);
  if (d <= 0) return "The risk acceptance must expire in the future.";
  if (d > MAX_ACCEPT_DAYS) return `A risk acceptance can last at most ${MAX_ACCEPT_DAYS} days; renew it when it expires.`;
  return null;
}

export type AcceptRow = { id: number; system_id: number; system: string; weakness: string; severity: string; status: string; acceptance_expires: string | null };
/** Digest reminders to the AO, AODR and ISSM for acceptances expired or expiring within 30 days. */
export function acceptanceReminders(rows: AcceptRow[], today: string): Reminder[] {
  return rows.flatMap((r) => {
    const st = poamAcceptance(r, today);
    if (st !== "Expired" && st !== "Expiring") return [];
    const d = days(today, r.acceptance_expires!);
    return [{
      system_id: r.system_id, system: r.system, kind: "POA&M" as const, urgency: st === "Expired" ? "Overdue" as const : "Due soon" as const, due: r.acceptance_expires,
      path: `/systems/${r.system_id}/poam/${r.id}`, roles: ["AO", "AODR", "ISSM"],
      title: `#${r.id} ${r.severity}: ${r.weakness.slice(0, 120)}: risk acceptance ${st === "Expired" ? `expired ${r.acceptance_expires} (${-d} days ago)` : d === 0 ? "expires today" : `expires in ${d} days`}. Renew it or remediate.`,
    }];
  });
}
