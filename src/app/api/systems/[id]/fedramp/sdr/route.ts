import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { sdrFor } from "@/lib/fedramp26";

export const dynamic = "force-dynamic";

/** The system's FedRAMP Security Decision Record as JSON (FedRAMP's draft SDR schema), for the provider to review and submit. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("fedramp");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const r = sdrFor(s.id, u.display_name);
  if (!r) return new Response("Record the system's FedRAMP certification type, path and class first.", { status: 409 });
  audit(u, "Exported FedRAMP Security Decision Record (JSON)", { system: s.id, details: { rules: r.sdr.fedRampRequirements.length, unanswered: r.gaps.rules.length } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_security-decision-record.json`;
  return new Response(JSON.stringify(r.sdr, null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
