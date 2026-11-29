// Reciprocity: other organizations that accept this system's authorization instead of assessing it again. Tracks who
// relies on the authorization, what they were given, and when their acceptance lapses. Pure.
import type { Reminder } from "./reminder-core.ts";

export const RECIPROCITY_STATUSES = ["Requested", "Accepted", "Declined", "Withdrawn"] as const;
export type Reciprocity = { id: number; organization: string; poc: string; status: string; requested_on: string | null; decided_on: string | null; expires_on: string | null; basis: string; conditions: string; notes: string };
export type ReciprocityState = "Requested" | "Accepted" | "Renewal due" | "Lapsed" | "Declined" | "Withdrawn";

/** Renewals within this many days of the acceptance (or the authorization) ending are flagged. */
export const RECIPROCITY_LEAD_DAYS = 60;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** When an acceptance ends: its own end date, or the authorization's termination date, whichever comes first. */
export function acceptanceEnds(r: Pick<Reciprocity, "expires_on">, atoExpiration: string | null): string | null {
  const xs = [r.expires_on, atoExpiration].filter((x): x is string => !!x).sort();
  return xs[0] ?? null;
}

export function reciprocityState(r: Pick<Reciprocity, "status" | "expires_on">, atoExpiration: string | null, today: string): ReciprocityState {
  if (r.status !== "Accepted") return r.status as ReciprocityState;
  const end = acceptanceEnds(r, atoExpiration);
  if (end && end < today) return "Lapsed";
  if (end && days(today, end) <= RECIPROCITY_LEAD_DAYS) return "Renewal due";
  return "Accepted";
}

/** Digest items: acceptances lapsed or due for renewal, and requests waiting more than 30 days. */
export function reciprocityReminders(s: { id: number; name: string; ato_expiration: string | null }, rs: Reciprocity[], today: string): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Authorization" as const, path: `/systems/${s.id}/authorize#reciprocity`, roles: ["ISSM", "SO"] };
  const out: Reminder[] = [];
  for (const r of rs) {
    const st = reciprocityState(r, s.ato_expiration, today), end = acceptanceEnds(r, s.ato_expiration);
    if (st === "Lapsed") out.push({ ...base, urgency: "Overdue", due: end, title: `${r.organization}'s acceptance of the authorization lapsed ${end}; renew it with the current package.` });
    else if (st === "Renewal due") out.push({ ...base, urgency: "Due soon", due: end, title: `${r.organization}'s acceptance of the authorization ends ${end}; send the renewed package.` });
    else if (st === "Requested" && r.requested_on && days(r.requested_on, today) > 30) out.push({ ...base, urgency: "Waiting", due: null, title: `${r.organization} has not decided on reciprocity requested ${r.requested_on}.` });
  }
  return out;
}
