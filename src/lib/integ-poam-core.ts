// Pure mapping from an integration finding to a POA&M item (no server imports, so it is unit-tested directly).
import { isOneOf } from "./guards-core.ts";
import type { Severity } from "./integ-core.ts";

export const INTEG_POAM_SOURCE = "Security tool integration";

/** Finding types that belong in a POA&M. Alerts and incidents are handled under incident response (IR-4, IR-6) instead. */
export const POAM_TYPES = ["vulnerability", "configuration"] as const;

/** DoD categories: critical and high are CAT I, medium CAT II, low and info CAT III. Unknown is treated as CAT II and said so. */
const POAM_RANK = ["very low", "low", "moderate", "high", "very high"];
/**
 * The severity a refreshed POA&M item keeps: the finding's when it is the same or higher, else the item's own. A tool
 * that now scores a finding lower doesn't lower the item; lowering a severity is a person's call (the ISSM's, for items
 * whose closure needs validation), made on the item.
 */
export function refreshedSeverity(current: string | null | undefined, fromFinding: string): string {
  const a = POAM_RANK.indexOf((current ?? "").trim().toLowerCase()), b = POAM_RANK.indexOf(fromFinding.trim().toLowerCase());
  return a > b ? current! : fromFinding;
}

export function catFor(sev: Severity | null): { cat: "CAT I" | "CAT II" | "CAT III"; poam: "High" | "Moderate" | "Low"; assumed: boolean } {
  if (sev === "critical" || sev === "high") return { cat: "CAT I", poam: "High", assumed: false };
  if (sev === "low" || sev === "info") return { cat: "CAT III", poam: "Low", assumed: false };
  return { cat: "CAT II", poam: "Moderate", assumed: sev == null };
}

export type PoamFinding = {
  id: number; type: string; title: string; severity: Severity | null; asset: string | null; asset_ip: string | null; cves: string[]; stig_rule: string | null;
  kev: boolean; kev_due: string | null; sources: string[]; first_seen: string; last_seen: string | null; due_date: string | null; risk: number | null; risk_why: string[];
  corr_why: string; remediation: string | null; marking: string | null; status: string;
};

/** Whether a finding may be raised as a POA&M item, and if not, why. */
export function poamBlocker(f: Pick<PoamFinding, "type" | "status">, systemId: number | null): string | null {
  if (!isOneOf(POAM_TYPES, f.type)) return `${f.type.charAt(0).toUpperCase()}${f.type.slice(1)}s are handled under incident response, not the POA&M.`;
  if (!systemId) return "The finding's asset is not assigned to a system.";
  if (f.status === "False positive") return "It is marked a false positive.";
  if (f.status === "Closed - verified") return "It is verified closed.";
  return null;
}

/** POA&M fields for a finding. The control is SI-2 for vulnerabilities and CM-6 for configuration settings. */
export function poamFields(f: PoamFinding) {
  const c = catFor(f.severity);
  const weakness = (f.type === "configuration" && f.stig_rule ? `${c.cat} STIG ${f.stig_rule}: ${f.title}` : `${c.cat} ${f.title}${f.cves[0] && !f.title.includes(f.cves[0]) ? ` (${f.cves[0]}${f.cves.length > 1 ? ` +${f.cves.length - 1}` : ""})` : ""}`).slice(0, 300);
  const description = [
    `Source: ${INTEG_POAM_SOURCE} (${f.sources.join(", ") || "unknown"}), integration finding #${f.id}`,
    `Asset: ${f.asset ?? "unknown"}${f.asset_ip && f.asset_ip !== f.asset ? ` (${f.asset_ip})` : ""}`,
    `Severity: ${f.severity ?? "unknown"} (${c.cat}${c.assumed ? ", assumed because no source gave a severity" : ""})`,
    f.cves.length ? `CVEs: ${f.cves.slice(0, 60).join(", ")}${f.cves.length > 60 ? ` (+${f.cves.length - 60})` : ""}` : "",
    f.stig_rule ? `STIG rule: ${f.stig_rule}` : "",
    f.kev ? `CISA KEV (BOD 22-01)${f.kev_due ? `: due ${f.kev_due}` : ""}` : "",
    `First detected: ${f.first_seen.slice(0, 10)}${f.last_seen ? `; last seen ${f.last_seen.slice(0, 10)}` : ""}`,
    f.risk != null ? `Risk score ${f.risk}: ${f.risk_why.join("; ")}` : "",
    `Grouping: ${f.corr_why}`,
    f.marking ? `Handling: ${f.marking}` : "",
  ].filter(Boolean).join("\n");
  return {
    weakness, description, severity: c.poam, control: f.type === "configuration" ? "cm-6" : "si-2",
    scheduled_completion: f.due_date, remediation_plan: (f.remediation ?? "").slice(0, 4000) || (f.type === "configuration" ? "Apply the STIG fix text and re-check." : "Apply the vendor fix and rescan."),
  };
}
