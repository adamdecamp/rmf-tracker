import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { oscalSsp, oscalPoam, oscalAssessmentResults, oscalEmpty } from "@/lib/oscal";

const KINDS = { ssp: oscalSsp, poam: oscalPoam, ar: oscalAssessmentResults } as const;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, kind } = await params;
  const s = getSystem(Number(id));
  const fn = KINDS[kind as keyof typeof KINDS];
  if (!s || !fn || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const empty = oscalEmpty(s, kind as "ssp" | "poam" | "ar");
  if (empty) return new Response(empty, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  audit(u, `Exported OSCAL ${kind.toUpperCase()}`, { system: s.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_${kind}_oscal.json`;
  return new Response(JSON.stringify(fn(s), null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
