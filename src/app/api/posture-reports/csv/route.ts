import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { bannerCsv } from "@/lib/table-core";
import { canViewPosture, latestPostureReports, postureCsvRows, postureTargets } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** Reported posture as CSV: each organization's latest report, one row each (administrators and posture viewers). */
export async function GET() {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  if (!canViewPosture(u)) return new Response("Not found", { status: 404 });
  const today = new Date().toISOString().slice(0, 10);
  const latest = latestPostureReports().map((o) => ({ ...o.latest.report, came_through: o.latest.came_through }));
  audit(u, "Exported reported posture", { details: { organizations: latest.length } });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv(postureCsvRows(latest, today, postureTargets()))), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="reported-posture-${today}.csv"`, "Cache-Control": "private, no-store" } });
}
