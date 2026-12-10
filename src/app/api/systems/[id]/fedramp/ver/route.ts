import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { verReports } from "@/lib/fedramp-ver";
import { isDate } from "@/lib/accred-core";

export const dynamic = "force-dynamic";

const KINDS = { vdt: "detail report", avi: "accepted vulnerability info", history: "historical activity" } as const;

/** FedRAMP vulnerability reports as JSON (FedRAMP's draft VER schemas): kind=vdt|avi with from and to dates, or kind=history. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("fedramp");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind") as keyof typeof KINDS;
  if (!(kind in KINDS)) return new Response("Unknown report", { status: 400 });
  const day = (v: string | null) => (v && isDate(v) ? v : null);
  const from = day(q.get("from")), to = day(q.get("to"));
  if (kind !== "history" && (!from || !to || to < from)) return new Response("Give the period as from and to dates.", { status: 400 });
  const r = verReports(s.id, from ? `${from}T00:00:00.000Z` : "", to ? `${to}T23:59:59.999Z` : "");
  audit(u, `Exported FedRAMP vulnerability report (${KINDS[kind]})`, { system: s.id, details: { from: from ?? undefined, to: to ?? undefined } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_fedramp-${kind}${from ? `_${from}_${to}` : ""}.json`;
  return new Response(JSON.stringify(r[kind], null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
