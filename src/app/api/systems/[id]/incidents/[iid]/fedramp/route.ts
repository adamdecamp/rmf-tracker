import { isOneOf } from "@/lib/guards-core";
import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { iecReportFor } from "@/lib/incidents";
import { IEC_REPORTS, type IecReport } from "@/lib/fedramp-iec-core";

export const dynamic = "force-dynamic";

/** An incident's FedRAMP Initial, Ongoing or Final Incident Report as JSON (FedRAMP's draft incident report schema). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; iid: string }> }) {
  const off = moduleGate("fedramp");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, iid } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const type = new URL(req.url).searchParams.get("type") ?? "Initial";
  if (!isOneOf(IEC_REPORTS, type)) return new Response("Unknown report type", { status: 400 });
  const r = iecReportFor(s.id, Number(iid), type as IecReport);
  if (!r) return new Response("Not found", { status: 404 });
  if (!r.report) return new Response(r.error ?? "Not available.", { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  audit(u, `Exported FedRAMP ${type} Incident Report (JSON)`, { system: s.id, entity: "incident", id: r.i.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_incident-${r.i.id}_${type.toLowerCase()}.json`;
  return new Response(JSON.stringify(r.report, null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
