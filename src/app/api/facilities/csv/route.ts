import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { facilitiesAcross, facilityFilterOf, facilityMatches, facilityCsvRow, FACILITY_CSV_HEAD } from "@/lib/facility";

import { systemIdsUnder } from "@/lib/orgs";
export const dynamic = "force-dynamic";

/** Facilities in use on every active system the user can see, under the page's filter (`?show=`), as CSV. */
export async function GET(req: Request) {
  const off = moduleGate("facilities");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const show = facilityFilterOf(new URL(req.url).searchParams.get("show"));
  const today = new Date().toISOString().slice(0, 10);
  const unit = Number(new URL(req.url).searchParams.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const mine = new URL(req.url).searchParams.get("mine") === "1";
  const rows = facilitiesAcross(u).filter((x) => (!under || under.has(x.s.id)) && (!mine || x.f.owner_id === u.id)).filter((x) => facilityMatches(x.f, x.k, show, today)).map(({ s, f, k }) => [s.name, s.acronym ?? "", s.classification ?? "", ...facilityCsvRow(f, k)]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported facilities across systems", { details: { rows: rows.length, show } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", "Classification", ...FACILITY_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="facilities_${show}_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
