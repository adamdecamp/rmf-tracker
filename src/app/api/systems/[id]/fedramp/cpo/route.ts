import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { cpoFor } from "@/lib/fedramp-cpo";

export const dynamic = "force-dynamic";

/** The FedRAMP Certification Package Overview as JSON (FedRAMP's draft FRC-CSO-PKG schema), for the provider to publish. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("fedramp");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const r = cpoFor(s.id);
  audit(u, "Exported FedRAMP Certification Package Overview (JSON)", { system: s.id, details: { gaps: r.gaps.length || undefined } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_certification-package-overview.json`;
  return new Response(JSON.stringify(r.json, null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
