import { audit } from "@/lib/auth";
import { systemControls, effImpl, effAssess } from "@/lib/systems";
import { authenticate, json, systemFor, notFound } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Every selected control with its implementation and assessment status. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const controls = systemControls(s.id).map((r) => ({
    control: r.label, id: r.control_id, title: r.title, included: !!r.included, type: r.control_type,
    implementation_status: effImpl(r), assessment_status: effAssess(r), last_assessed: r.last_assessed, responsible_role: r.responsible_role, statement: r.impl_statement,
  }));
  audit(c.user, "API: read controls", { system: s.id, details: { via: c.via, controls: controls.length } });
  return json({ system: { id: s.id, name: s.name, acronym: s.acronym }, controls });
}
