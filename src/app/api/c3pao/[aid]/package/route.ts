import { signedInUser } from "@/lib/auth";
import { assignedAssessment } from "@/lib/c3pao";
import { c3paoPackage } from "@/lib/c3pao-package";

export const dynamic = "force-dynamic";

/** The evidence package, for the external assessor assigned to the assessment. */
export async function GET(_req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const u = await signedInUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const a = assignedAssessment(u, Number((await params).aid));
  if (!a) return new Response("Not found", { status: 404 });
  const p = c3paoPackage(u, a);
  return new Response(new Uint8Array(p.body), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.name}"`, "Cache-Control": "private, no-store", "X-Package-SHA256": p.hash } });
}
