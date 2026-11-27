import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem, systemControls } from "@/lib/systems";
import { controlsCsv, poamCsv, csv } from "@/lib/oscal";
import { ztData, ztReadiness, ZT_LABEL, type ZtMode } from "@/lib/zt";
import type { System } from "@/lib/systems";
import { currentFindings, effSeverity, catOf } from "@/lib/stig";

const STATUS: Record<string, string> = { Open: "Open", NotAFinding: "Not a Finding", Not_Applicable: "Not Applicable", Not_Reviewed: "Not Reviewed" };
function stigCsv(s: System) {
  return csv([
    ["Host", "STIG", "Vuln ID", "Rule ID", "STIG ID", "Rule Title", "CAT", "Severity Override", "Status", "CCIs", "Controls", "Finding Details", "Comments"],
    ...currentFindings(s.id).map((f) => [f.host_name, f.stig_title, f.vuln_id, f.rule_id, f.rule_ver, f.rule_title, catOf(effSeverity(f)), f.severity_override ? catOf(f.severity_override) : "", STATUS[f.status] ?? f.status, (JSON.parse(f.ccis) as string[]).join(" "), (JSON.parse(f.controls) as string[]).map((c) => c.toUpperCase()).join(" "), f.finding_details, f.comments]),
  ]);
}

function ztCsv(s: System, mode: ZtMode, t: number) {
  const d = ztData();
  const R = ztReadiness(systemControls(s.id), mode, t);
  return csv([
    ["Activity", "Name", "Pillar", "Capability", "Level", "ZIG Phase", "Status", "Compliant", "Partial", "Non-compliant", "N/A", "Not assessed", "Not in system", "Coverage %", "Mapped controls", "Source"],
    ...d.acts.map((a) => { const r = R.acts[a.id]; return [a.id, a.name, a.pillar, `${a.capId} ${a.capName}`, a.level, a.phase === "D" ? "Discovery" : a.phase, ZT_LABEL[r.st], r.cnt.C, r.cnt.P, r.cnt.N, r.cnt.A, r.cnt.X, r.cnt.M, r.coverage, a.controls.join(" "), a.cite]; }),
    [],
    [`Roll-up rule: ${mode}${mode === "threshold" ? ` (${t}%)` : ""}. Dataset ${d.version} built ${d.built}. Generated ${new Date().toISOString()}.`],
  ]);
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, file } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const mode = (["standard", "strict", "threshold"].includes(q.get("mode") ?? "") ? q.get("mode") : "standard") as ZtMode;
  const body = file === "controls.csv" ? controlsCsv(s) : file === "poam.csv" ? poamCsv(s) : file === "stigs.csv" ? stigCsv(s) : file === "zt.csv" ? ztCsv(s, mode, Number(q.get("t")) || 80) : null;
  if (body == null) return new Response("Not found", { status: 404 });
  audit(u, `Exported ${file}`, { system: s.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_${file}`;
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
