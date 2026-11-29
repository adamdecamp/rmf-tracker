import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { cryptoPicture } from "@/lib/crypto";

export const dynamic = "force-dynamic";

/** A system's cryptographic inventory: each use with its checks and quantum exposure, the summary, and the SC-13 suggestion. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = cryptoPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    summary: p.summary,
    sc13: p.result,
    items: p.list.map((x) => {
      const k = p.check.get(x.id)!;
      return {
        id: x.id, name: x.name, use: x.use, status: x.status, protects_cui: !!x.protects_cui, component: x.component_name, algorithms: x.algorithms,
        quantum: k.quantum, quantum_recorded: x.quantum || null, legacy: k.legacy, module: x.module, vendor: x.vendor, validation: x.validation || "Unknown",
        cmvp_cert: x.cmvp_cert || null, cert_status: x.cert_status || null, sunset_date: x.sunset_date, pq_plan: x.pq_plan, pq_target: x.pq_target,
        issues: k.issues, warnings: k.warnings, notes: x.notes, updated_at: x.updated_at,
      };
    }),
  };
  audit(c.user, "API: read cryptographic inventory", { system: s.id, details: { via: c.via } });
  return json(body);
}
