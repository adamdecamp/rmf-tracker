import "server-only";
import { all } from "./db";
import type { User } from "./auth";
import { poamAcceptance, acceptanceNeedsAction, type PoamAcceptance } from "./poam-accept-core";

export type RenewRow = { id: number; system_id: number; system: string; acronym: string | null; weakness: string; severity: string; acceptance_expires: string | null; state: PoamAcceptance };

/** POA&M risk acceptances on systems where the user is AO or AODR that have expired, expire within 30 days, or have no expiry: soonest first, those without an expiry last. */
export function acceptancesToRenew(u: User, today = new Date().toISOString().slice(0, 10)): RenewRow[] {
  return all<Omit<RenewRow, "state"> & { status: string }>(
    `SELECT p.id, p.system_id, s.name AS system, s.acronym, p.weakness, p.severity, p.status, p.acceptance_expires FROM poam_items p JOIN systems s ON s.id = p.system_id
     WHERE p.status = 'Risk Accepted' AND s.disposed_at IS NULL AND p.system_id IN (SELECT system_id FROM system_roles WHERE user_id = ? AND role IN ('AO', 'AODR'))
     ORDER BY p.acceptance_expires IS NULL, p.acceptance_expires, p.id`, u.id)
    .map((r) => ({ ...r, state: poamAcceptance(r, today)! }))
    .filter((r) => acceptanceNeedsAction(r.state))
    .map(({ status: _s, ...r }) => r);
}
