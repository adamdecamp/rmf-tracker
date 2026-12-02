import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { postureMatrix } from "@/lib/posture";

/** Framework posture: one row per scope and profile family, with the decision in force and the latest assessment. */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const fam = new URL(req.url).searchParams.get("family") ?? "";
  const m = postureMatrix(u, { family: fam || undefined });
  const rows: string[][] = [];
  for (const r of m.rows) for (const f of m.families) {
    const c = r.cells.get(f.family)!;
    rows.push([r.scope.name, f.title, f.family, c.state, c.decision ?? "", c.from ?? "", c.latest?.name ?? "", c.latest?.edition ?? "", c.latest?.status ?? "", c.latest ? String(c.latest.pct) : "", c.latest ? String(c.latest.satisfied) : "", c.latest ? String(c.latest.inScope) : "", c.latest ? String(c.latest.notAssessed) : "", c.latest?.at ?? "", c.history.map((h) => `${h.at} ${h.pct}%`).join(" → "), c.reassess ? (c.reassess.state === "Never assessed" ? "No completed assessment" : `${c.reassess.state} ${c.reassess.due}`) : ""]);
  }
  audit(u, "Exported framework posture", { details: { rows: rows.length } });
  const head = ["Scope", "Profile", "Family", "State", "Decision", "Decided For", "Latest Assessment", "Edition", "Status", "Readiness %", "Satisfied", "In Scope", "Not Assessed", "Date", "Trend (Completed)", "Reassessment"];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([["Readiness is from recorded results, not an audit opinion."], [], head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="framework_posture_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
