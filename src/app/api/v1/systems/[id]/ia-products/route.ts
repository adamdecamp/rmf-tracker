import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { iaPicture } from "@/lib/niap";

export const dynamic = "force-dynamic";

/** A system's IA and IA-enabled products with their NIAP evaluation, where each stands against SA-4(7), and the SA-4(7) suggestion. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("inventory");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = iaPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    niap_required: p.required, national_security_system: p.nss, dod: p.dod,
    summary: p.summary,
    sa4_7: p.result,
    products: p.list.map((x) => {
      const k = p.check.get(x.component_id)!;
      return {
        component_id: x.component_id, name: x.name, kind: x.kind, vendor: x.vendor || null, model: x.model || x.version || null, role: x.role, technology: x.technology || null,
        niap: x.niap || null, pcl_id: x.pcl_id || null, protection_profile: x.pp || null, maintenance_date: x.maintenance_date, waiver: x.waiver || null, waiver_expires: x.waiver_expires,
        state: k.state, meets_sa4_7: k.ok, problems: k.problems, notes: x.notes || null, updated_at: x.updated_at,
      };
    }),
  };
  audit(c.user, "API: read IA products", { system: s.id, details: { via: c.via } });
  return json(body);
}
