import "server-only";
import { all } from "./db";
import { systemRows } from "./org-batch";
import type { User } from "./auth";
import { poamAcceptance, acceptanceNeedsAction, type PoamAcceptance } from "./poam-accept-core";
import { remediationTimelines } from "./remediation";
import { beyondTimeline, type Timelines } from "./remediation-core";

export type RenewRow = { id: number; system_id: number; system: string; acronym: string | null; weakness: string; severity: string; acceptance_expires: string | null; state: PoamAcceptance };

/** POA&M risk acceptances on systems where the user is AO or AODR that have expired, expire within 30 days, or have no expiry: soonest first, those without an expiry last. */
export function acceptancesToRenew(u: User, today = new Date().toISOString().slice(0, 10)): RenewRow[] {
  return all<Omit<RenewRow, "state"> & { status: string }>(
    `SELECT p.id, p.system_id, s.name AS system, s.acronym, p.weakness, p.severity, p.status, p.acceptance_expires FROM poam_items p JOIN systems s ON s.id = p.system_id
     WHERE p.status = 'Risk Accepted' AND s.disposed_at IS NULL AND p.system_id IN (SELECT system_id FROM effective_roles WHERE user_id = ? AND role IN ('AO', 'AODR'))
     ORDER BY p.acceptance_expires IS NULL, p.acceptance_expires, p.id`, u.id)
    .map((r) => ({ ...r, state: poamAcceptance(r, today)! }))
    .filter((r) => acceptanceNeedsAction(r.state))
    .map(({ status: _s, ...r }) => r);
}

/** One system's POA&M items needing the AO or a justification: risk acceptances expired, expiring within 30 days or with no
 * expiry (as "#id weakness" labels), and open items scheduled beyond the remediation timeline for their severity. */
export function poamAcceptPicture(systemId: number, today = new Date().toISOString().slice(0, 10), t: Timelines = remediationTimelines()) {
  const rows = systemRows<{ id: number; weakness: string; severity: string; status: string; scheduled_completion: string | null; created_at: string; acceptance_expires: string | null }>("poamAcceptRows", systemId, "system_id", (where, by) =>
    `SELECT id, weakness, severity, status, scheduled_completion, created_at, acceptance_expires${by ? ", system_id" : ""} FROM poam_items WHERE ${where} AND status IN ('Open', 'Ongoing', 'Risk Accepted') ORDER BY ${by}id`, true);
  const label = (r: { id: number; weakness: string }) => `#${r.id} ${r.weakness.slice(0, 60)}`;
  const by = (s: PoamAcceptance) => rows.filter((r) => poamAcceptance(r, today) === s).map(label);
  return { expired: by("Expired"), expiring: by("Expiring"), noExpiry: by("No expiry"), beyond: rows.filter((r) => beyondTimeline(r, t)).map(label) };
}
