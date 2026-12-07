import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { privacyAcross, privacyFilterOf, privacyMatches, privacyCsvRow, PRIVACY_CSV_HEAD } from "@/lib/privacy";
import { systemIdsUnder } from "@/lib/orgs";

export const dynamic = "force-dynamic";

/** Each live system the user can see, with its PTA and PIA state and open privacy obligations, under the page's filter, as CSV. */
export async function GET(req: Request) {
  const off = moduleGate("privacy");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const show = privacyFilterOf(q.get("show"));
  const unit = Number(q.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const rows = privacyAcross(u).filter((x) => (!under || under.has(x.s.id)) && privacyMatches(x.sum, show))
    .map(({ s, sum }) => [s.name, s.acronym ?? "", ...privacyCsvRow(sum)]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported privacy across systems", { details: { rows: rows.length, show } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", ...PRIVACY_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="privacy_${show}_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
