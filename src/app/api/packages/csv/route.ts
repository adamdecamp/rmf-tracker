import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { findPackages, PKG_CSV_HEAD, pkgCsvRow } from "@/lib/packages";

export const dynamic = "force-dynamic";

/** A software package search across the systems the user can see, as CSV: one row per SBOM package or inventory item. */
export async function GET(req: Request) {
  const off = moduleGate("packages");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const p = new URL(req.url).searchParams;
  const r = findPackages(u, (p.get("q") ?? "").slice(0, 500), (p.get("versions") ?? "").slice(0, 500), p.get("contains") === "1");
  if (!r.query) return new Response("Give a package name, package URL or CPE.", { status: 400 });
  if (r.error) return new Response(`Affected versions: ${r.error}`, { status: 400 });
  const ranged = r.range.length > 0;
  const today = new Date().toISOString().slice(0, 10);
  const slug = r.queryText.replace(/^pkg:|^cpe:2\.3:/, "").replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "search";
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported a software package search", { details: { query: r.queryText, versions: r.rangeText, rows: r.hits.length } });
  return new Response(csv([...(banner ? [[banner]] : []), PKG_CSV_HEAD, ...r.hits.map((h) => pkgCsvRow(h, ranged)), ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="packages_${slug}_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
