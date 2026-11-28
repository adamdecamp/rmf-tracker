import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem, systemControls } from "@/lib/systems";
import { controlsCsv, poamCsv, csv } from "@/lib/oscal";
import { ztData, ztReadiness, ZT_LABEL, type ZtMode } from "@/lib/zt";
import type { System } from "@/lib/systems";
import { currentFindings, effSeverity, catOf } from "@/lib/stig";
import { currentVulns, dueDate, SEVERITY_NAME } from "@/lib/scan";
import { ppsmPicture, PPS_CSV_HEAD, ppsCsvRow } from "@/lib/ppsm";
import { components, HW_HEAD, SW_HEAD, hwRow, swRow } from "@/lib/inventory";
import { interconnectPicture, IC_CSV_HEAD, icCsvRow } from "@/lib/interconnect";

const STATUS: Record<string, string> = { Open: "Open", NotAFinding: "Not a Finding", Not_Applicable: "Not Applicable", Not_Reviewed: "Not Reviewed" };
function stigCsv(s: System) {
  return csv([
    ["Host", "STIG", "Vuln ID", "Rule ID", "STIG ID", "Rule Title", "CAT", "Severity Override", "Status", "CCIs", "Controls", "Finding Details", "Comments"],
    ...currentFindings(s.id).map((f) => [f.host_name, f.stig_title, f.vuln_id, f.rule_id, f.rule_ver, f.rule_title, catOf(effSeverity(f)), f.severity_override ? catOf(f.severity_override) : "", STATUS[f.status] ?? f.status, (JSON.parse(f.ccis) as string[]).join(" "), (JSON.parse(f.controls) as string[]).map((c) => c.toUpperCase()).join(" "), f.finding_details, f.comments]),
  ]);
}

function scanCsv(s: System) {
  return csv([
    ["Host", "IP", "Plugin ID", "Plugin Name", "Family", "Severity", "CAT", "Port", "Protocol", "CVSS v3", "VPR", "Exploit Available", "CVEs", "IAVM", "First Seen", "Remediation Due", "Last Scanned", "Synopsis", "Solution", "Plugin Output"],
    ...currentVulns(s.id).map((v) => [v.host_key, v.ip, v.plugin_id, v.plugin_name, v.family, SEVERITY_NAME[v.severity], catOf(v.cat), v.port, v.protocol, v.cvss3 ?? "", v.vpr ?? "", v.exploit ? "Yes" : "No",
      (JSON.parse(v.cves) as string[]).join(" "), (JSON.parse(v.iavm) as string[]).join(" "), v.first_seen.slice(0, 10), dueDate(v.first_seen, v.cat), v.scan_end.slice(0, 10), v.synopsis, v.solution, v.output]),
  ]);
}

function ppsmCsv(s: System) {
  const { entries, cmp } = ppsmPicture(s.id);
  return csv([PPS_CSV_HEAD, ...entries.map((e) => ppsCsvRow(e, cmp.seen.get(e.id)))]);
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
  const body = file === "controls.csv" ? controlsCsv(s) : file === "poam.csv" ? poamCsv(s) : file === "stigs.csv" ? stigCsv(s) : file === "scans.csv" ? scanCsv(s) : file === "ppsm.csv" ? ppsmCsv(s) : file === "interconnections.csv" ? (() => { const p = interconnectPicture(s.id); return csv([IC_CSV_HEAD, ...p.list.map((c) => icCsvRow(c, p.check.get(c.id)!))]); })() : file === "hardware.csv" ? csv([HW_HEAD, ...components(s.id).filter((c) => c.kind === "Hardware").map(hwRow)]) : file === "software.csv" ? csv([SW_HEAD, ...components(s.id).filter((c) => c.kind === "Software").map(swRow)]) : file === "zt.csv" ? ztCsv(s, mode, Number(q.get("t")) || 80) : null;
  if (body == null) return new Response("Not found", { status: 404 });
  audit(u, `Exported ${file}`, { system: s.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_${file}`;
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
