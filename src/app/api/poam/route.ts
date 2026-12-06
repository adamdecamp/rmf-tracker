import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { remediationTimelines } from "@/lib/remediation";
import { orgPoamItems, readFilter, applyFilter, csvRow, CSV_HEAD } from "@/lib/poam-org";

export const dynamic = "force-dynamic";

/** The organization POA&M list as CSV, with the same filters as the page. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const today = new Date().toISOString().slice(0, 10);
  const tl = remediationTimelines();
  const rows = applyFilter(orgPoamItems(u, Number(sp.unit) || null), readFilter(sp), today, tl);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported organization POA&M", { details: { items: rows.length, filter: sp } });
  return new Response(csv([...(banner ? [[banner]] : []), CSV_HEAD, ...rows.map((i) => csvRow(i, today, tl)), ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="poam_all_systems_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
