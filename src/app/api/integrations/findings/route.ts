import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { findings } from "@/lib/integ";

export const dynamic = "force-dynamic";

/** One timestamp form in the export: UTC ISO 8601 without milliseconds (stored values come from both sources and this server). */
const utc = (t: string | null) => !t ? "" : /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t) ? t.replace(" ", "T") + "Z" : t.replace(/\.\d+Z$/, "Z");

/** Findings as CSV, with the same filters as the page, scoped to the systems the user can see. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const status = q.get("status") ?? "active";
  const rows = findings(u, { type: q.get("type") || undefined, severity: q.get("severity") || undefined, status: status === "all" ? undefined : status, source: q.get("source") || undefined, system: Number(q.get("system")) || undefined,
    owner: q.get("owner") === "me" ? u.id : undefined, q: q.get("q") || undefined, since: q.get("since") || undefined, limit: 50_000 });
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported integration findings", { details: { rows: rows.length } });
  const head = ["ID", "Type", "Title", "Asset", "System", "Severity", "Risk", "Status", "CVEs", "STIG Rule", "KEV", "Sources", "Observations", "Owner", "Due", "First Seen", "Last Seen", "Needs Review", "Marking", "POA&M Item", "POA&M Status"];
  const body = rows.map((r) => [r.id, r.type, r.title, r.asset ?? "", r.system ?? "", r.severity ?? "unknown", r.risk ?? "", r.status, (JSON.parse(r.cves) as string[]).join(" "), r.stig_rule ?? "", r.kev ? "Yes" : "No", r.sources ?? "", r.obs, r.owner ?? "", r.due_date ?? "", utc(r.first_seen), utc(r.last_seen), r.review ? "Yes" : "No", r.marking, r.poam_id ?? "", r.poam_status ?? ""].map(String));
  return new Response(csv([...(banner ? [[banner]] : []), head, ...body, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="integration_findings_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
