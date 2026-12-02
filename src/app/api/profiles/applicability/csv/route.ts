import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { applicability, stateOf } from "@/lib/applicability";

/** Applicability decisions the user can see (the organization's, and those of systems they can see). */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const fam = new URL(req.url).searchParams.get("family") ?? "";
  const rows = applicability(u).filter((r) => !fam || r.family === fam)
    .map((r) => [r.title, r.family, r.system ?? (r.unit ? `Business unit: ${r.unit}` : "Organization"), r.decision, stateOf(r).label, r.rationale, r.source, r.review_by ?? "", r.decided_by ?? "", r.decided_at, String(r.assessments)]);
  audit(u, "Exported framework applicability", { details: { rows: rows.length } });
  const head = ["Profile", "Family", "Scope", "Decision", "State", "Rationale", "Source", "Review By", "Decided By", "Decided At", "Assessments"];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="framework_applicability_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
