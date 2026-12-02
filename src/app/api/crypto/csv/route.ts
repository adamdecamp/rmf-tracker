import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { visibleSystems } from "@/lib/portfolio";
import { overallImpact } from "@/lib/systems";
import { systemIdsUnder } from "@/lib/orgs";
import { cryptoPicture, CRYPTO_CSV_HEAD, cryptoCsvRow } from "@/lib/crypto";

export const dynamic = "force-dynamic";

/**
 * The cryptographic inventory of every active system the user can see, retired uses left out, as CSV. `?quantum=vulnerable`
 * keeps only uses that rely on quantum-vulnerable public-key algorithms (the inventory NSM-10 and OMB M-23-02 ask for).
 */
export async function GET(req: Request) {
  const off = moduleGate("crypto");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const unit = Number(q.get("unit")) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const vulnerable = q.get("quantum") === "vulnerable";
  const rows: string[][] = [];
  for (const s of visibleSystems(u).filter((x) => !x.disposed_at && (!under || under.has(x.id)))) {
    const p = cryptoPicture(s.id);
    for (const c of p.list) {
      if (c.status === "Retired") continue;
      const k = p.check.get(c.id)!;
      if (vulnerable && k.quantum !== "Quantum-vulnerable") continue;
      rows.push([s.name, s.acronym ?? "", overallImpact(s) ?? "", ...cryptoCsvRow(c, k)]);
    }
  }
  const banner = getSetting("classification_banner") || "";
  const today = new Date().toISOString().slice(0, 10);
  audit(u, "Exported cryptographic inventory across systems", { details: { rows: rows.length, quantum_vulnerable_only: vulnerable } });
  return new Response(csv([...(banner ? [[banner]] : []), ["System", "Acronym", "Impact", ...CRYPTO_CSV_HEAD], ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="crypto_inventory${vulnerable ? "_quantum_vulnerable" : ""}_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
