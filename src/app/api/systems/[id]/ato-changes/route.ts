import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { getSetting } from "@/lib/db";
import { bannerCsv, csv } from "@/lib/table-core";
import { compare } from "@/lib/ato-baseline";
import { CSV_HEAD, csvRows } from "@/lib/ato-baseline-core";

export const dynamic = "force-dynamic";

/** Changes since authorization as CSV: the latest baseline, or `?b=` for an earlier one. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const s = getSystem(Number((await params).id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const b = Number(new URL(req.url).searchParams.get("b")) || undefined;
  const c = await compare(s.id, b);
  if (!c || !c.base) return new Response("Not found", { status: 404 });
  const rows = csvRows(c.changes);
  audit(u, "Exported changes since authorization", { system: s.id, details: { baseline: c.row.id, decision_date: c.row.decision_date, rows: rows.length } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_changes_since_${c.row.decision_date}.csv`;
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([CSV_HEAD, ...rows])), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
