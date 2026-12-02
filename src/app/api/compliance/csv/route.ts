import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { orgFrameworkRows } from "@/lib/compliance";
import { orgCsvRow, ORG_CSV_HEAD, target } from "@/lib/frameworks-core";
import { cmmcReadinessFor } from "@/lib/cmmc-ready";

export const dynamic = "force-dynamic";

/** Every required framework on every system the user can see, with its standing, dates, plan and scope, as CSV. */
export async function GET(req: Request) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const rows = orgFrameworkRows(u, Number(q.get("unit")) || null, today).filter((r) => (!q.get("fw") || r.target === q.get("fw"))
    && (!q.get("state") || (q.get("state") === "attention" ? r.standing.tone !== "ok" || r.plan.state === "None" || r.plan.state === "Overdue" || (r.affirm_due ?? "9") <= today : r.standing.state === q.get("state"))));
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported frameworks across systems", { details: { rows: rows.length } });
  // Readiness for CMMC rows, computed once per system.
  const rd = new Map<number, ReturnType<typeof cmmcReadinessFor>>();
  const ready = (id: number) => { if (!rd.has(id)) rd.set(id, cmmcReadinessFor(id, today)); return rd.get(id)!; };
  const withReady = (r: (typeof rows)[number]) => { const x = target(r.target)?.level ? ready(r.system_id) : null; return [...orgCsvRow(r), x ? String(x.failing) : "", x ? String(x.warnings) : ""]; };
  return new Response(csv([...(banner ? [[banner]] : []), [...ORG_CSV_HEAD, "Readiness: To Fix", "Readiness: To Review"], ...rows.map(withReady), ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="frameworks_across_systems_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
