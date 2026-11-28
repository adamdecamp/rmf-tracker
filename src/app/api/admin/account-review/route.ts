import { currentUser, audit } from "@/lib/auth";
import { csv } from "@/lib/oscal";
import { getSetting } from "@/lib/db";
import { reviewById, reviewLines, reviewCsvRow, REVIEW_CSV_HEAD } from "@/lib/account-review";

export const dynamic = "force-dynamic";

/** One account review as CSV, for the AC-2 evidence file (administrators only). */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  const r = reviewById(Number(new URL(req.url).searchParams.get("id")));
  if (!r) return new Response("No such review.", { status: 404 });
  const banner = getSetting("classification_banner") || "";
  const rows: string[][] = [
    ...(banner ? [[banner]] : []),
    ["Account review (AC-2 j)", `${getSetting("org_name") ?? ""}`],
    ["Completed (UTC)", r.at], ["Reviewer", r.reviewer], ["Accounts reviewed", String(r.accounts)], ["Kept", String(r.kept)], ["Disabled", String(r.disabled)], ["Notes", r.notes],
    [],
    REVIEW_CSV_HEAD, ...reviewLines(r).map(reviewCsvRow),
    ...(banner ? [[], [banner]] : []),
  ];
  audit(u, "Exported account review", { entity: "account_review", id: r.id });
  return new Response(csv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="account_review_${r.at.slice(0, 10)}_${r.id}.csv"`, "Cache-Control": "private, no-store" } });
}
