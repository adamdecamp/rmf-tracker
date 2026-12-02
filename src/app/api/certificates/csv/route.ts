import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { certsAcross, certFilterOf, certMatches, certCsvRow, CERT_CSV_HEAD } from "@/lib/certs";

import { systemIdsUnder } from "@/lib/orgs";
export const dynamic = "force-dynamic";

/** Certificates in use on every active system the user can see, under the page's filter (`?show=`), as CSV. */
export async function GET(req: Request) {
  const off = moduleGate("pki");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const show = certFilterOf(new URL(req.url).searchParams.get("show"));
  const unit = Number(new URL(req.url).searchParams.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const mine = new URL(req.url).searchParams.get("mine") === "1";
  const rows = certsAcross(u).filter((x) => (!under || under.has(x.s.id)) && (!mine || x.c.owner_id === u.id)).filter((x) => certMatches(x.k, show, x.c)).map(({ s, c, k }) => [s.name, s.acronym ?? "", ...certCsvRow(c, k)]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported certificates across systems", { details: { rows: rows.length, show } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", ...CERT_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="pki_certificates_${show}_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
