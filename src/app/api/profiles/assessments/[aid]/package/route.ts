import { moduleGate } from "@/lib/modules";
import { currentUser } from "@/lib/auth";
import { assessmentById } from "@/lib/profile-assess";
import { assessmentPackage } from "@/lib/profile-package";

export const dynamic = "force-dynamic";

/** The assessment evidence package (ZIP), for anyone who can see the assessment. */
export async function GET(_req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const a = assessmentById(u, Number((await params).aid));
  if (!a) return new Response("Not found", { status: 404 });
  const p = assessmentPackage(u, a);
  return new Response(new Uint8Array(p.body), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.name}"`, "Cache-Control": "private, no-store", "X-Package-SHA256": p.hash } });
}
