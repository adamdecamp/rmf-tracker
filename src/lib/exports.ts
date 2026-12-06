import "server-only";
import { remediationTimelines } from "./remediation";
import { catDays } from "./remediation-core";
import { systemControls, type System } from "./systems";
import { controlsCsv, poamCsv, csv } from "./oscal";
import { ztData, ztReadiness, ZT_LABEL, type ZtMode } from "./zt";
import { currentFindings, effSeverity, catOf } from "./stig";
import { currentVulns, SEVERITY_NAME } from "./scan";
import { iavmNotices, effectiveDue } from "./iavm";
import { ppsmPicture, PPS_CSV_HEAD, ppsCsvRow } from "./ppsm";
import { components, HW_HEAD, SW_HEAD, hwRow, swRow } from "./inventory";
import { interconnectPicture, IC_CSV_HEAD, icCsvRow } from "./interconnect";
import { cryptoPicture, CRYPTO_CSV_HEAD, cryptoCsvRow } from "./crypto";
import { sanitizationRecords, SANITIZE_CSV_HEAD, sanitizeCsvRow } from "./sanitize";
import { maintenanceRecords, maintenanceRoster, MAINT_CSV_HEAD, maintCsvRow, ROSTER_CSV_HEAD, rosterCsvRow } from "./maintenance";
import { kevMap, kevMatches } from "./kev";

import { systemDirectives, directiveCsvRow, DIRECTIVE_CSV_HEAD } from "./directives";
import { iaPicture, iaCsvRow, IA_CSV_HEAD } from "./niap";
import { certPicture, CERT_CSV_HEAD, certCsvRow } from "./certs";
import { facilityPicture, FACILITY_CSV_HEAD, facilityCsvRow } from "./facility";
import { fr26, frResponses } from "./fedramp26";
import { systemPrograms, ACCRED_CSV_HEAD, accredCsvRows } from "./accred";
import { registration } from "./registration";
import { frProfile, frRules, frRuleCsvRow, frResponseMap, frResponseFor, FR_RULES_CSV_HEAD } from "./fedramp26-core";
const STATUS: Record<string, string> = { Open: "Open", NotAFinding: "Not a Finding", Not_Applicable: "Not Applicable", Not_Reviewed: "Not Reviewed" };
function stigCsv(s: System) {
  return csv([
    ["Host", "STIG", "Vuln ID", "Rule ID", "STIG ID", "Rule Title", "CAT", "Severity Override", "Status", "CCIs", "Controls", "Finding Details", "Comments"],
    ...currentFindings(s.id).map((f) => [f.host_name, f.stig_title, f.vuln_id, f.rule_id, f.rule_ver, f.rule_title, catOf(effSeverity(f)), f.severity_override ? catOf(f.severity_override) : "", STATUS[f.status] ?? f.status, (JSON.parse(f.ccis) as string[]).join(" "), (JSON.parse(f.controls) as string[]).map((c) => c.toUpperCase()).join(" "), f.finding_details, f.comments]),
  ]);
}

function scanCsv(s: System) {
  const notices = iavmNotices(), kev = kevMap();
  return csv([
    ["Host", "IP", "Plugin ID", "Plugin Name", "Family", "Severity", "CAT", "Port", "Protocol", "CVSS v3", "VPR", "Exploit Available", "CVEs", "IAVM", "CISA KEV", "First Seen", "Remediation Due", "Due Basis", "Last Scanned", "Synopsis", "Solution", "Plugin Output"],
    ...currentVulns(s.id).map((v) => { const cv = JSON.parse(v.cves) as string[], d = effectiveDue(v.first_seen, v.cat, JSON.parse(v.iavm) as string[], notices, cv, kev, catDays(remediationTimelines())); return [v.host_key, v.ip, v.plugin_id, v.plugin_name, v.family, SEVERITY_NAME[v.severity], catOf(v.cat), v.port, v.protocol, v.cvss3 ?? "", v.vpr ?? "", v.exploit ? "Yes" : "No",
      cv.join(" "), (JSON.parse(v.iavm) as string[]).join(" "), kevMatches(cv, kev).map((k) => `${k.cve} (due ${k.due})`).join(" "), v.first_seen.slice(0, 10), d.due, d.basis, v.scan_end.slice(0, 10), v.synopsis, v.solution, v.output]; }),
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

export const CSV_EXPORTS = ["controls.csv", "poam.csv", "stigs.csv", "scans.csv", "ppsm.csv", "interconnections.csv", "crypto.csv", "ia-products.csv", "sanitization.csv", "maintenance.csv", "maintenance-personnel.csv", "certificates.csv", "facilities.csv", "directives.csv", "hardware.csv", "software.csv", "zt.csv", "fedramp-rules.csv", "accreditation.csv"] as const;

/** A CSV export by file name, or null when the name is unknown. */
export function csvExport(s: System, file: string, zt: { mode: ZtMode; t: number } = { mode: "standard", t: 80 }): string | null {
  switch (file) {
    case "controls.csv": return controlsCsv(s);
    case "poam.csv": return poamCsv(s);
    case "stigs.csv": return stigCsv(s);
    case "scans.csv": return scanCsv(s);
    case "ppsm.csv": return ppsmCsv(s);
    case "interconnections.csv": { const p = interconnectPicture(s.id); return csv([IC_CSV_HEAD, ...p.list.map((c) => icCsvRow(c, p.check.get(c.id)!))]); }
    case "crypto.csv": { const p = cryptoPicture(s.id); return csv([CRYPTO_CSV_HEAD, ...p.list.map((c) => cryptoCsvRow(c, p.check.get(c.id)!))]); }
    case "sanitization.csv": return csv([SANITIZE_CSV_HEAD, ...sanitizationRecords(s.id).map(sanitizeCsvRow)]);
    case "maintenance-personnel.csv": { const day = new Date().toISOString().slice(0, 10); return csv([ROSTER_CSV_HEAD, ...maintenanceRoster(s.id).map((e) => rosterCsvRow(e, day))]); }
    case "maintenance.csv": { const roster = maintenanceRoster(s.id); return csv([MAINT_CSV_HEAD, ...maintenanceRecords(s.id).map((r) => maintCsvRow(r, roster))]); }
    case "fedramp-rules.csv": { const p = frProfile(...(() => { const r = registration(s.id); return [r.fr_type, r.fr_path, r.fr_class] as const; })()); const m = frResponseMap(frResponses(s.id)); return csv([FR_RULES_CSV_HEAD, ...(p ? frRules(fr26(), p).map((r) => frRuleCsvRow(r, frResponseFor(m, "FRR", r.id))) : [])]); }
    case "accreditation.csv": return csv([ACCRED_CSV_HEAD, ...systemPrograms(s.id).flatMap(accredCsvRows)]);
    case "certificates.csv": { const p = certPicture(s.id); return csv([CERT_CSV_HEAD, ...p.rows.map(({ c, k }) => certCsvRow(c, k))]); }
    case "facilities.csv": { const p = facilityPicture(s.id); return csv([FACILITY_CSV_HEAD, ...p.rows.map(({ f, k }) => facilityCsvRow(f, k))]); }
    case "ia-products.csv": { const p = iaPicture(s.id); return csv([IA_CSV_HEAD, ...p.list.map((x) => iaCsvRow(x, p.check.get(x.component_id)!))]); }
    case "directives.csv": { const day = new Date().toISOString().slice(0, 10); return csv([DIRECTIVE_CSV_HEAD, ...systemDirectives(s.id, day).map((x) => directiveCsvRow(x.d, { ...x.r, system: s.name }, day))]); }
    case "hardware.csv": return csv([HW_HEAD, ...components(s.id).filter((c) => c.kind === "Hardware").map(hwRow)]);
    case "software.csv": return csv([SW_HEAD, ...components(s.id).filter((c) => c.kind === "Software").map(swRow)]);
    case "zt.csv": return ztCsv(s, zt.mode, zt.t);
    default: return null;
  }
}
