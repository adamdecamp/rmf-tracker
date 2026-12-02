import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { canViewPosture, latestPostureReports, reportedDirectives, filterDirectives, directivesCsvRows, ourOpenDirectives, DIRECTIVE_SHOWS, type DirectiveShow } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** Every reported directive, one row per organization, as CSV (?show=, ?q= as on the page), for administrators and posture viewers. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  if (!canViewPosture(u)) return new Response("Not found", { status: 404 });
  const p = new URL(req.url).searchParams, today = new Date().toISOString().slice(0, 10);
  const show = (DIRECTIVE_SHOWS.find(([k]) => k === p.get("show"))?.[0] ?? "all") as DirectiveShow;
  const xs = filterDirectives(reportedDirectives(latestPostureReports().map((o) => o.latest), ourOpenDirectives()).directives, show, (p.get("q") ?? "").slice(0, 100));
  audit(u, "Exported reported directives", { details: { show, directives: xs.length } });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv(directivesCsvRows(xs))), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="reported-directives-${today}.csv"`, "Cache-Control": "private, no-store" } });
}
