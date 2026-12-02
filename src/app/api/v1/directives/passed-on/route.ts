import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { all } from "@/lib/db";
import { authenticate, json } from "@/lib/api";
import { canViewPosture } from "@/lib/posture-report";
import { canManageDirectives, type Directive } from "@/lib/directives";
import { passedOnFile } from "@/lib/passed-on";

export const dynamic = "force-dynamic";

/**
 * The open directives this organization passed on to those below (Security directives, Pass on), in the pass-on file's
 * columns, for their RAMP's daily pull of targets and directives. Token owner: an administrator, posture viewer or ISSM.
 * Pulling doesn't pass anything on: only directives already passed on from here are served, with those closed here in the
 * last year listed (number, date, note) under `closed`. Sealed, and signed with this installation's key when one is set,
 * like the targets: below, a RAMP that requires signed files takes them only when signed by a key it trusts for this
 * organization.
 */
export async function GET(req: Request) {
  const off = moduleGate("directives");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  if (!canViewPosture(c.user) && !canManageDirectives(c.user)) return json({ error: "The token's owner doesn't see reported posture or record directives." }, 403);
  const list = all<Directive>("SELECT * FROM directives WHERE status <> 'Closed' AND passed_on_at IS NOT NULL ORDER BY COALESCE(comply_due, '9999'), number");
  const file = passedOnFile(list, true);
  audit(c.user, "API: read passed-on directives", { details: { via: c.via, directives: list.length, closed: file.closed.length } });
  return json(file);
}
