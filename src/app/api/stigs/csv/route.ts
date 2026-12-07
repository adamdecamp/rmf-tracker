import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { stigAcross, stigFilterOf, stigMatches, stigCsvRow, STIG_CSV_HEAD } from "@/lib/stig";
import { systemIdsUnder } from "@/lib/orgs";

export const dynamic = "force-dynamic";

/** Each live system the user can see, with its current STIG checklists summed, under the page's filter, as CSV. */
export async function GET(req: Request) {
  const off = moduleGate("stigs");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const show = stigFilterOf(q.get("show"));
  const unit = Number(q.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const rows = stigAcross(u).filter((x) => (!under || under.has(x.s.id)) && stigMatches(x.sum, show))
    .map(({ s, sum }) => [s.name, s.acronym ?? "", ...stigCsvRow(sum)]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported STIG checklists across systems", { details: { rows: rows.length, show } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", ...STIG_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="stigs_${show}_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
