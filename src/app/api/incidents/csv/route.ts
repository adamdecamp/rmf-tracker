import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { incidentsAcross, incidentFilterOf, incidentMatches, catName, INCIDENT_CSV_HEAD } from "@/lib/incidents";
import { systemIdsUnder } from "@/lib/orgs";

export const dynamic = "force-dynamic";

/** Incidents on every live system the user can see (open, and closed within the lookback), under the page's filter, as CSV. */
export async function GET(req: Request) {
  const off = moduleGate("incidents");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const show = incidentFilterOf(q.get("show"));
  const unit = Number(q.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const rows = incidentsAcross(u).filter((i) => (!under || under.has(i.system_id)) && incidentMatches(i, show))
    .map((i) => [i.system, i.acronym ?? "", String(i.id), i.title, catName(i.category), i.impact, i.pii ? "Yes" : "No", i.stage, i.detected_at, i.report.state, i.report.due ?? "", i.reported_at ?? "", i.report_to, i.report_ref, i.closed_at ?? ""]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported incidents across systems", { details: { rows: rows.length, show } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", ...INCIDENT_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="incidents_${show}_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
