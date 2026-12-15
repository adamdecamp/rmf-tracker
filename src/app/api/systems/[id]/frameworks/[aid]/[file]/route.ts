import { isOneOf } from "@/lib/guards-core";
import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { getSystem } from "@/lib/systems";
import { csv } from "@/lib/oscal";
import { fwAssessment, fwCsvRows, FW_FILES } from "@/lib/frameworks";

export const dynamic = "force-dynamic";

/** An 800-171 or CMMC assessment as CSV: results, objective results, or the evidence artifact hash list. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; aid: string; file: string }> }) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, aid, file } = await params;
  const s = getSystem(Number(id));
  const a = fwAssessment(Number(aid));
  if (!s || !a || a.system_id !== s.id || !canView(u, s.id) || !isOneOf(FW_FILES, file)) return new Response("Not found", { status: 404 });
  const rows = fwCsvRows(a, file as (typeof FW_FILES)[number], s.name);
  const banner = getSetting("classification_banner") || "";
  audit(u, `Exported framework assessment ${file}`, { system: s.id, entity: "fw_assessment", id: a.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_${a.target}_${a.id}_${file}`;
  return new Response(csv([...(banner ? [[banner]] : []), ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
