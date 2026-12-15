import { currentUser, audit } from "@/lib/auth";
import { csv, bannerCsv } from "@/lib/table-core";
import { getSetting } from "@/lib/db";
import { exportReport, specFromParams, describe } from "@/lib/report";
export const dynamic = "force-dynamic";

/** The report builder's result as CSV, over the systems the user can see. Same parameters as the /reports page. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Not found", { status: 404 });
  const p = new URL(req.url).searchParams;
  const spec = specFromParams((k) => p.get(k) ?? undefined, (k) => p.getAll(k));
  const r = await exportReport(u, spec);
  audit(u, "Exported a report", { details: { report: describe(spec), rows: r.rows.length, truncated: r.more } });
  const body = csv([r.columns.map((c) => c.label), ...r.rows.map((row) => row.map((v) => (v == null ? "" : String(v))))]);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(bannerCsv(getSetting("classification_banner") || "", body), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="report_${spec.source}_${stamp}.csv"`, "Cache-Control": "private, no-store" } });
}
