import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { all, getSetting, run } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { getDirective, canManageDirectives, passOnRow, PASS_ON_HEAD, type Directive } from "@/lib/directives";
import { passedOnFile } from "@/lib/passed-on";
import { fromOtherSite } from "@/lib/fetch-site-core";

export const dynamic = "force-dynamic";

/**
 * The open directives (or one, ?id=) as a file to pass on to the organizations below. By default the RAMP file (JSON):
 * sealed, signed with this installation's key when one is set, naming this organization and, for the whole list, carrying
 * those passed on and closed here in the last year, so their RAMP records where each came from and flags the closed ones.
 * ?as=csv gives a spreadsheet in the same columns instead, for other tools. Administrators and ISSMs, who record directives.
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
  // Each organization below is now expected to report where it stands on these (Reported directives). Not when a link on
  // another site opened this: that would add directives to the posture reports sent up without anyone here choosing to.
  const record = !fromOtherSite(req.headers);
  if (record) for (const d of list) run("UPDATE directives SET passed_on_at = datetime('now') WHERE id = ?", d.id);
  const asCsv = new URL(req.url).searchParams.get("as") === "csv";
  audit(u, "Passed on security directives", { entity: "directive", id: one?.id, details: { directives: list.map((d) => d.number).slice(0, 50), as: asCsv ? "csv" : "ramp", ...(record ? {} : { recorded: false, from: "another site" }) } });
  if (!asCsv) return new Response(JSON.stringify(passedOnFile(list, !one), null, 1), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="directives-to-pass-on${slug}_${today}.json"`, "Cache-Control": "private, no-store" },
  });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([PASS_ON_HEAD, ...list.map(passOnRow)])), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="directives-to-pass-on${slug}_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
