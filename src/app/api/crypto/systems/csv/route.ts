import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { cryptoAcross, cryptoFilterOf, cryptoMatches, cryptoAcrossCsvRow, CRYPTO_ACROSS_CSV_HEAD } from "@/lib/crypto";
import { systemIdsUnder } from "@/lib/orgs";

export const dynamic = "force-dynamic";

/** Each live system the user can see, with its cryptographic inventory summary, under the page's filter, as CSV (one row a system; /api/crypto/csv gives one row a use). */
export async function GET(req: Request) {
  const off = moduleGate("crypto");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const show = cryptoFilterOf(q.get("show"));
  const unit = Number(q.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const rows = cryptoAcross(u).filter((x) => (!under || under.has(x.s.id)) && cryptoMatches(x.sum, show))
    .map(({ s, sum }) => [s.name, s.acronym ?? "", ...cryptoAcrossCsvRow(sum)]);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported cryptography across systems", { details: { rows: rows.length, show } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", ...CRYPTO_ACROSS_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="cryptography_systems_${show}_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
