import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { directiveList, responseState } from "@/lib/directives";

export const dynamic = "force-dynamic";

/**
 * Security directives (SI-5) and the responses of the token user's systems: where each stands, when it is due, and any
 * POA&M item. Query: status=open (default), closed or all. Systems the user can't see are counted, not named.
 */
export async function GET(req: Request) {
  const off = moduleGate("directives");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const want = new URL(req.url).searchParams.get("status") ?? "open";
  if (!["open", "closed", "all"].includes(want)) return json({ error: "status is open, closed or all." }, 400);
  const today = new Date().toISOString().slice(0, 10);
  const body = directiveList(c.user, today).filter((d) => want === "all" || (want === "closed") === (d.status === "Closed")).map((d) => ({
    id: d.id, number: d.number, kind: d.kind, title: d.title, issuer: d.issuer || null, status: d.status,
    issued_on: d.issued_on, acknowledge_by: d.ack_due, comply_by: d.comply_due, report_by: d.report_due, report_sent: d.reported_on, report_reference: d.report_ref || null, controls: d.controls || null,
    summary: { systems: d.sum.systems, done: d.sum.done, not_met: d.sum.notMet, open: d.sum.open, overdue: d.sum.overdue, not_acknowledged: d.sum.notAcknowledged, due_soon: d.sum.dueSoon, percent_done: d.sum.pct },
    hidden_systems: d.hidden,
    systems: d.rows.map((r) => {
      const k = responseState(d, r, today);
      return { system_id: r.system_id, system: r.system, response: r.status, state: k.state, due: k.due, acknowledged_on: r.acknowledged_on, completed_on: r.completed_on,
        extension_to: r.extension_to, poam_id: r.poam_id, notes: r.notes || null };
    }),
  }));
  audit(c.user, "API: read security directives", { details: { via: c.via, directives: body.length } });
  return json(body);
}
