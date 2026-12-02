import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { ocrFor } from "@/lib/fedramp-ocr";

export const dynamic = "force-dynamic";

/** A FedRAMP Ongoing Certification Report as JSON (FedRAMP's draft OCR schema). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; rid: string }> }) {
  const off = moduleGate("fedramp");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, rid } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const r = ocrFor(s.id, Number(rid));
  if (!r) return new Response("Not found", { status: 404 });
  audit(u, "Exported FedRAMP Ongoing Certification Report (JSON)", { system: s.id, details: { id: r.row.id, from: r.row.period_from, to: r.row.period_to } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_ocr_${r.row.period_from}_${r.row.period_to}.json`;
  return new Response(JSON.stringify(r.json, null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
