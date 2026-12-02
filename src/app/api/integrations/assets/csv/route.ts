import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { assets } from "@/lib/integ";

/** The integration asset inventory with the page's filters, scoped to the systems the user can see. */
export async function GET(req: Request) {
  const off = moduleGate("integrations");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const list = assets(u, { system: Number(q.get("system")) || undefined, q: (q.get("q") ?? "").slice(0, 100) || undefined, review: q.get("review") === "1", source: (q.get("source") ?? "").slice(0, 60) || undefined });
  const rows = list.map((a) => [a.id, a.name, a.kind, a.system ?? "", a.environment, a.hostname ?? "", a.fqdn ?? "", a.ip ?? "", a.mac ?? "", a.os ?? "", a.app_id ?? "", a.sources ?? "", a.open, a.review ? "Yes" : "No", a.first_seen, a.last_seen].map(String));
  audit(u, "Exported integration assets", { details: { rows: rows.length } });
  const head = ["ID", "Name", "Kind", "System", "Environment", "Hostname", "FQDN", "IP", "MAC", "OS", "Application", "Sources", "Open Findings", "Uncertain Match", "First Seen", "Last Seen"];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="integration_assets_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
