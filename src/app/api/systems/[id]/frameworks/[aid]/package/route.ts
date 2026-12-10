import { moduleGate } from "@/lib/modules";
import { currentUser, canView } from "@/lib/auth";
import { fwAssessment } from "@/lib/frameworks";
import { c3paoPackage } from "@/lib/c3pao-package";

export const dynamic = "force-dynamic";

/** The C3PAO evidence package of a CMMC assessment, for anyone who can see its system. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; aid: string }> }) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, aid } = await params;
  const a = fwAssessment(Number(aid));
  if (!a || a.system_id !== Number(id) || !canView(u, a.system_id)) return new Response("Not found", { status: 404 });
  const p = c3paoPackage(u, a);
  return new Response(new Uint8Array(p.body), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.name}"`, "Cache-Control": "private, no-store", "X-Package-SHA256": p.hash } });
}
