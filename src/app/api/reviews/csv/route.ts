import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { reviewsAcross, reviewFilterOf, reviewMatches, activityOf, REVIEW_CSV_HEAD } from "@/lib/reviews";
import { controlAcronym } from "@/lib/emass-core";
import { systemIdsUnder } from "@/lib/orgs";

export const dynamic = "force-dynamic";

/** Active recurring reviews on every live system the user can see, under the page's filters, as CSV. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const show = reviewFilterOf(q.get("show"));
  const unit = Number(q.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const act = q.get("activity") ?? "";
  const rows = reviewsAcross(u)
    .filter((r) => (!under || under.has(r.system_id)) && (!act || activityOf(r) === act) && reviewMatches({ state: r.state.state, lastOutcome: r.lastOutcome }, show))
    .map((r) => [r.system, r.acronym ?? "", r.title, r.control_id ? controlAcronym(r.control_id) : "", String(r.months), r.owner_role, r.state.state, r.state.due, r.lastOn ?? "", r.lastOutcome ?? ""]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported recurring reviews across systems", { details: { rows: rows.length, show, activity: act || undefined } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", ...REVIEW_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="recurring_reviews_${show}_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
