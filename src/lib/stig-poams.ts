import "server-only";
import { get, run, tx } from "./db";
import { audit, assertRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { getSystem } from "./systems";
import { withRev } from "./rev";
import { currentFindings, effSeverity, catOf } from "./stig";
import { remediationTimelines } from "./remediation";
import { catDays } from "./remediation-core";

export const STIG_POAM_SOURCE = "STIG / SCAP";
const CAT_SEVERITY: Record<string, string> = { high: "High", medium: "Moderate", low: "Low" };
/** Days after now by STIG category, from the organization's remediation timelines (CAT I as High, II as Moderate, III as Low). */
const catDaysOffset = (sev: string) => { const d = catDays(remediationTimelines()); return `+${d[sev as keyof typeof d] ?? d.medium} days`; };

/**
 * One POA&M item per open STIG rule at or above `minSev`, listing the affected hosts. An open item already made for the
 * rule (same vulnerability ID) is refreshed rather than duplicated, even when its category was overridden or a new STIG
 * release changed the rule version or title since.
 */
export function stigPoamsFor(u: User, systemId: number, minSev: string) {
  assertRole(u, systemId, [...EDITOR_ROLES, "SCA"], "create POA&M items");
  const rank: Record<string, number> = { high: 3, medium: 2, low: 1 };
  const open = currentFindings(systemId, { status: "Open" }).filter((f) => rank[effSeverity(f)] >= (rank[minSev] ?? 1));
  const byRule = new Map<string, typeof open>();
  for (const f of open) { const k = `${f.stig_title}|${f.vuln_id}`; byRule.set(k, [...(byRule.get(k) ?? []), f]); }
  const rev = getSystem(systemId)!.control_rev;
  let made = 0, updated = 0;
  tx(() => {
    for (const list of byRule.values()) {
      const f = list[0], sev = effSeverity(f), hosts = [...new Set(list.map((x) => x.host_name))];
      const weak = `${catOf(sev)} ${f.vuln_id} ${f.rule_ver}: ${f.rule_title}`.slice(0, 300);
      const controls: string[] = JSON.parse(f.controls);
      const ccis = (JSON.parse(f.ccis) as string[]).join(", ") || "none";
      const desc = [`STIG: ${f.stig_title}`, `Affected hosts (${hosts.length}): ${hosts.join(", ")}`, `CCIs: ${ccis}`, `Controls: ${controls.map((c) => c.toUpperCase()).join(", ") || "unmapped"}`, f.finding_details ? `Finding details: ${f.finding_details.slice(0, 1500)}` : ""].filter(Boolean).join("\n");
      // The weakness reads "CAT <n> <vuln id> <rule version>: <title>"; the vulnerability ID is what stays the same.
      const existing = get<{ id: number }>(
        `SELECT id FROM poam_items WHERE system_id = ? AND status IN ('Open','Ongoing') AND (weakness = ? OR (source = ? AND substr(weakness, 1, 4) = 'CAT ' AND instr(weakness, ?) > 0))
         ORDER BY weakness = ? DESC, id LIMIT 1`, systemId, weak, STIG_POAM_SOURCE, ` ${f.vuln_id} `, weak);
      if (existing) { run("UPDATE poam_items SET description = ?, updated_at = datetime('now') WHERE id = ?", desc, existing.id); updated++; continue; }
      run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion, remediation_plan) VALUES (?,?,?,?,?,?, date('now', ?), ?)",
        systemId, controls[0] ? withRev(rev, controls[0]) : null, weak, desc, STIG_POAM_SOURCE, CAT_SEVERITY[sev] ?? "Moderate", catDaysOffset(sev), f.fix_text.slice(0, 4000));
      made++;
    }
  });
  audit(u, "Created POA&M items from STIG findings", { system: systemId, details: { created: made, updated, min: minSev } });
  return { made, updated };
}
