import { currentUser, audit } from "@/lib/auth";
import { csv } from "@/lib/oscal";
import { portfolioRows, csvRow, CSV_HEAD } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const rows = portfolioRows(u);
  audit(u, "Exported portfolio report", { details: { systems: rows.length } });
  return new Response(csv([CSV_HEAD, ...rows.map(csvRow)]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="portfolio_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
