import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { scnFor } from "@/lib/changes";

export const dynamic = "force-dynamic";

/** A change's FedRAMP Significant Change Notification as JSON (FedRAMP's draft SCN schema). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const off = moduleGate("fedramp");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, cid } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const r = scnFor(s.id, Number(cid));
  if (!r) return new Response("Not found", { status: 404 });
  if (!r.json) return new Response("Only adaptive and transformative changes get a Significant Change Notification; evaluate the change first.", { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  audit(u, "Exported FedRAMP Significant Change Notification (JSON)", { system: s.id, entity: "change", id: r.c.id, details: { type: r.s.type } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_change-${r.c.id}_scn.json`;
  return new Response(JSON.stringify(r.json, null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
