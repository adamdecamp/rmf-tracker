import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { all, getSetting, run } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { getDirective, canManageDirectives, passOnRow, PASS_ON_HEAD, type Directive } from "@/lib/directives";

export const dynamic = "force-dynamic";

/**
 * The open directives (or one, ?id=) as a file to pass on to the organizations below: one row each, in the columns their
 * RAMP's directive import reads. Administrators and ISSMs, who record directives.
 */
export async function GET(req: Request) {
  const off = moduleGate("directives");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  if (!canManageDirectives(u)) return new Response("Only administrators and ISSMs pass directives on.", { status: 403 });
  const id = Number(new URL(req.url).searchParams.get("id")) || null;
  const one = id ? getDirective(id) : null;
  if (id && (!one || one.status === "Closed")) return new Response("No such open directive", { status: 404 });
  const list = one ? [one] : all<Directive>("SELECT * FROM directives WHERE status <> 'Closed' ORDER BY COALESCE(comply_due, '9999'), number");
  const today = new Date().toISOString().slice(0, 10);
  const slug = one ? `_${one.number.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60)}` : "";
  // Each organization below is now expected to report where it stands on these (Reported directives).
  for (const d of list) run("UPDATE directives SET passed_on_at = datetime('now') WHERE id = ?", d.id);
  audit(u, "Passed on security directives", { entity: "directive", id: one?.id, details: { directives: list.map((d) => d.number).slice(0, 50) } });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([PASS_ON_HEAD, ...list.map(passOnRow)])), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="directives-to-pass-on${slug}_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
