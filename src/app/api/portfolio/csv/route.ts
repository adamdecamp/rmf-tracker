import { currentUser, audit } from "@/lib/auth";
import { csv } from "@/lib/oscal";
import { portfolioRows, csvRow, CSV_HEAD } from "@/lib/portfolio";
import { systemIdsUnder } from "@/lib/orgs";

import { bannerCsv } from "@/lib/table-core";
import { getSetting } from "@/lib/db";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const unit = Number(new URL(req.url).searchParams.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const rows = portfolioRows(u).filter((r) => !under || under.has(r.id));
  audit(u, "Exported portfolio report", { details: { systems: rows.length } });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([CSV_HEAD, ...rows.map(csvRow)])), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="portfolio_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
