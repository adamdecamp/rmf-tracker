import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { authenticate, json } from "@/lib/api";
import { canViewPosture, sealedPassedOn, PASSED_ON_FORMAT } from "@/lib/posture-report";
import { canManageDirectives, passOnRow, PASS_ON_HEAD, type Directive } from "@/lib/directives";

export const dynamic = "force-dynamic";

/**
 * The open directives this organization passed on to those below (Security directives, Pass on), in the pass-on file's
 * columns, for their RAMP's daily pull of targets and directives. Token owner: an administrator, posture viewer or ISSM.
 * Pulling doesn't pass anything on: only directives already passed on from here are served, with those closed here in the
 * last year listed (number, date, note) under `closed`.
 */
export async function GET(req: Request) {
  const off = moduleGate("directives");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  if (!canViewPosture(c.user) && !canManageDirectives(c.user)) return json({ error: "The token's owner doesn't see reported posture or record directives." }, 403);
  const list = all<Directive>("SELECT * FROM directives WHERE status <> 'Closed' AND passed_on_at IS NOT NULL ORDER BY COALESCE(comply_due, '9999'), number");
  // Passed-on directives closed here in the last year, so the organizations below learn an order was finished or rescinded.
  const closed = all<{ number: string; closed_at: string | null; closed_note: string }>("SELECT number, closed_at, closed_note FROM directives WHERE status = 'Closed' AND passed_on_at IS NOT NULL AND COALESCE(closed_at, updated_at, created_at) >= datetime('now', '-365 days') ORDER BY number LIMIT 2000");
  audit(c.user, "API: read passed-on directives", { details: { via: c.via, directives: list.length, closed: closed.length } });
  // Sealed, and signed with this installation's key when one is set, like the targets: below, a RAMP that requires signed
  // files takes the directives only when signed by a key it trusts for this organization.
  return json(sealedPassedOn({ format: PASSED_ON_FORMAT, version: 1, organization: getSetting("org_name") || "Unnamed organization", as_of: new Date().toISOString(),
    head: PASS_ON_HEAD, rows: list.map(passOnRow), closed: closed.map((d) => ({ number: d.number, closed_at: d.closed_at, note: d.closed_note.slice(0, 500) })) }));
}
