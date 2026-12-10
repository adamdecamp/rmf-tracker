import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { profile } from "@/lib/profiles";
import { profileReferences } from "@/lib/map-suggest";

/** NIST's CSF 2.0 informative references for one profile edition, one row per reference (identifiers only). */
export async function GET(_req: Request, { params }: { params: Promise<{ pid: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const p = profile(Number((await params).pid));
  if (!p) return new Response("Not found", { status: 404 });
  const x = profileReferences(p);
  if (!x) return new Response("This profile has no bundled informative references.", { status: 404 });
  const rows: string[][] = [];
  for (const [req, groups] of x.by) for (const g of groups) for (const ref of g.refs) rows.push([req, g.source, ref]);
  audit(u, "Exported informative references", { details: { profile: `${p.family} ${p.edition}`, rows: rows.length } });
  const head = x.kind === "listed" ? ["CSF 2.0 Subcategory", "Source", "Reference"] : ["Requirement", "Listed By", "CSF 2.0 Subcategory"];
  const note = [`${x.label}. ${x.caveat}`];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([note, [], head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${`${p.family}_${p.edition}`.replace(/[^A-Za-z0-9._-]+/g, "_")}_informative_references.csv"`, "Cache-Control": "private, no-store" } });
}
