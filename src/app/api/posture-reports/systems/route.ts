import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { canViewPosture, latestPostureReports, reportedSystems, filterSystems, systemsCsvRows, SYSTEM_SHOWS, type SystemShow } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** Every reported system as CSV (?show=, ?q= as on the page), for administrators and posture viewers. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  if (!canViewPosture(u)) return new Response("Not found", { status: 404 });
  const p = new URL(req.url).searchParams, today = new Date().toISOString().slice(0, 10);
  const show = (SYSTEM_SHOWS.find(([k]) => k === p.get("show"))?.[0] ?? "all") as SystemShow;
  const rows = filterSystems(reportedSystems(latestPostureReports().map((o) => o.latest), today).rows, show, (p.get("q") ?? "").slice(0, 100));
  audit(u, "Exported reported systems", { details: { show, systems: rows.length } });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv(systemsCsvRows(rows))), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="reported-systems-${today}.csv"`, "Cache-Control": "private, no-store" } });
}
