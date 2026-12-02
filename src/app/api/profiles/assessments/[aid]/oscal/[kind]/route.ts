import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { assessmentById } from "@/lib/profile-assess";
import { oscalProfileCatalog, oscalProfileResults } from "@/lib/profile-oscal";

/** OSCAL 1.1.2 JSON for a profile assessment: the assessment results (ar), or the profile edition as a catalog (catalog). */
export async function GET(_req: Request, { params }: { params: Promise<{ aid: string; kind: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { aid, kind } = await params;
  const a = assessmentById(u, Number(aid));
  if (!a) return new Response("Not found", { status: 404 });
  if (kind !== "ar" && kind !== "catalog") return new Response("Not found", { status: 404 });
  const doc = kind === "ar" ? oscalProfileResults(a) : oscalProfileCatalog(a.profile_id);
  audit(u, "Exported OSCAL for a profile assessment", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { kind } });
  const name = kind === "ar" ? "assessment-results.json" : "profile-catalog.json";
  return new Response(JSON.stringify(doc, null, 2), { headers: { "Content-Type": `application/oscal.${kind === "ar" ? "ar" : "catalog"}+json; charset=utf-8`, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
