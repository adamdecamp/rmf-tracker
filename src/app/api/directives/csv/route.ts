import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { getDirective, responsesFor, directiveCsvRow, DIRECTIVE_CSV_HEAD, type Directive } from "@/lib/directives";

export const dynamic = "force-dynamic";

/**
 * Security directives and each system's response, as CSV: every directive, or one (?id=), with a row per system the user
 * can see. The compliance report an issuer asks for: who is done, who is late, and the degree of noncompliance.
 */
export async function GET(req: Request) {
  const off = moduleGate("directives");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id")) || null;
  const one = id ? getDirective(id) : null;
  if (id && !one) return new Response("Directive not found", { status: 404 });
  const list = one ? [one] : all<Directive>("SELECT * FROM directives ORDER BY status = 'Closed', COALESCE(comply_due, '9999'), id DESC");
  const today = new Date().toISOString().slice(0, 10);
  const rows: string[][] = [];
  for (const d of list) {
    const { rows: rs } = responsesFor(u, d.id);
    if (!rs.length) rows.push([d.number, d.kind, d.title, d.issuer, d.issued_on ?? "", d.ack_due ?? "", d.comply_due ?? "", d.report_due ?? "", ...Array(DIRECTIVE_CSV_HEAD.length - 8).fill("")]);
    for (const r of rs) rows.push(directiveCsvRow(d, r, today));
  }
  const slug = one ? `_${one.number.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60)}` : "";
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported security directives", { entity: "directive", id: one?.id, details: { directives: list.length, rows: rows.length } });
  return new Response(csv([...(banner ? [[banner]] : []), DIRECTIVE_CSV_HEAD, ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="directives${slug}_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
