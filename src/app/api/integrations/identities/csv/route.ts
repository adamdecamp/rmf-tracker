import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { identities } from "@/lib/integ";

/** The identity inventory with the page's filters; counts cover only findings on systems the user can see. */
export async function GET(req: Request) {
  const off = moduleGate("integrations");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const list = identities(u, { q: (q.get("q") ?? "").slice(0, 100) || undefined, env: (q.get("env") ?? "").slice(0, 60) || undefined });
  const rows = list.map((r) => [r.account, r.domain, r.upn ?? "", r.environment, r.open, r.findings, r.systems ?? "", r.sources ?? "", r.first_seen, r.last_seen].map(String));
  audit(u, "Exported integration identities", { details: { rows: rows.length } });
  const head = ["Account", "Domain", "UPN", "Environment", "Open Findings", "Findings", "Systems", "Sources", "First Seen", "Last Seen"];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="integration_identities_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
