import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { registrationPicture } from "@/lib/registration";

export const dynamic = "force-dynamic";

/** A system's registration profile (P-18), with its CSSP alignment, DISN connection approval and consistency checks. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const { reg: r, cssp, conn, checks } = registrationPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    registration: {
      classification: r.classification || null, networks: r.networks, nss: r.nss, fisma_reportable: r.fisma_reportable, mission_criticality: r.mission_criticality || null,
      hva: r.hva, hva_id: r.hva_id || null, cloud_model: r.cloud_model || null, cloud_level: r.cloud_level || null, cloud_provider: r.cloud_provider || null,
      operated_by: r.operated_by || null, dod_component: r.dod_component || null, ditpr_id: r.ditpr_id || null, inventory_id: r.inventory_id || null, updated_at: r.updated_at,
    },
    cssp: { provider: r.cssp_provider || null, signed: r.cssp_signed, expires: r.cssp_expires, status: cssp.status, days_left: cssp.days },
    disn_connection: { approval: r.connection_approval || null, reference: r.connection_ref || null, expires: r.connection_expires, status: conn.status, days_left: conn.days },
    checks: checks.map((x) => ({ level: x.level === "red" ? "conflict" : "check", text: x.text })),
  };
  audit(c.user, "API: read registration profile", { system: s.id, details: { via: c.via } });
  return json(body);
}
