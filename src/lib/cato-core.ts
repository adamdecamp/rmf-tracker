// Toward continuous authorization (cATO): indicators drawn from this system's records for the three competencies the
// DoD CIO memorandum "Continuous Authorization to Operate (cATO)" (February 2, 2022) names: continuous monitoring and
// risk management, active cyber defense, and a secure software supply chain. They show where the records stand; the
// AO's determination and DoD's evaluation of a cATO request are made elsewhere. Pure.

import type { Posture } from "./conmon-core.ts";

export const AREAS = ["Continuous monitoring and risk management", "Active cyber defense", "Secure software supply chain"] as const;
export type CatoArea = (typeof AREAS)[number];
export type CatoStatus = "pass" | "warn" | "fail" | "na";
export type CatoCheck = { area: CatoArea; id: string; title: string; cite: string; status: CatoStatus; detail: string; path: string };

export type CatoFacts = {
  posture: Posture;
  /** A continuous monitoring strategy is written down (CA-7). */
  strategy: boolean;
  /** The latest monthly ConMon report submitted to the AO, if any. */
  lastReport: { month: string; acknowledged: boolean } | null;
  /** The current month, YYYY-MM. */
  month: string;
  cssp: "None" | "Current" | "Expiring" | "Expired" | "No dates";
  dod: boolean;
  sboms: number;
  /** Change requests recorded in the last year. */
  changes: number;
  /** Records in the maintenance log (0 when none is kept). */
  maintRecords?: number;
};

const prevMonth = (m: string) => { const [y = NaN, mo = NaN] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
const n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
const its = (v: number) => (v === 1 ? "its" : "their");
/** Join the non-empty parts into one sentence, or "" when there are none. */
const sentence = (parts: (string | false | 0 | undefined)[]) => { const s = parts.filter(Boolean).join("; "); return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : ""; };

export function catoChecks(f: CatoFacts): CatoCheck[] {
  const out: CatoCheck[] = [];
  const p = f.posture;
  let area: CatoArea = AREAS[0];
  const add = (id: string, title: string, cite: string, status: CatoStatus, detail: string, path: string) => out.push({ area, id, title, cite, status, detail, path });

  // 1. Continuous monitoring and risk management.
  const days = p.atoDays;
  const current = (p.atoStatus === "ATO" || p.atoStatus === "ATO with Conditions") && days != null && days >= 0;
  add("ato", "A current authorization to build on", "DoDI 8510.01", !current ? "fail" : p.atoStatus === "ATO" ? "pass" : "warn",
    current ? (p.atoStatus === "ATO" ? `ATO, ${n(days!, "day")} left.` : `ATO with conditions, ${n(days!, "day")} left; close out the conditions.`)
      : days != null && days < 0 && p.atoStatus.startsWith("ATO") ? `The ${p.atoStatus} expired ${n(-days, "day")} ago; continuous authorization starts from a current ATO.`
      : `The authorization status is ${p.atoStatus || "not recorded"}; continuous authorization starts from a current ATO.`, "authorize");
  add("strategy", "Continuous monitoring strategy written", "CA-7", f.strategy ? "pass" : "fail", f.strategy ? "Recorded on the Select step." : "No continuous monitoring strategy is recorded.", "select");
  const r = f.lastReport, prev = prevMonth(f.month);
  add("reports", "Monthly reports to the AO", "CA-7(g), PM-31", !r ? "fail" : r.month >= prev && r.acknowledged ? "pass" : "warn",
    !r ? "No monthly continuous monitoring report has been submitted." : r.month < prev ? `The last report was for ${r.month}; ${prev} has not been submitted.`
      : r.acknowledged ? `The ${r.month} report was submitted and acknowledged.` : `The ${r.month} report awaits the AO's acknowledgment.`, "conmon");
  add("assessments", "Control assessments current", "CA-2, CA-7", p.overdueAssessments ? "warn" : "pass",
    p.overdueAssessments ? `${n(p.overdueAssessments, "control")} past ${its(p.overdueAssessments)} reassessment date.` : "No control is past its reassessment date.", "controls");
  add("reviews", "Recurring reviews on schedule", "CA-7", p.reviewsOverdue ? "warn" : "pass", p.reviewsOverdue ? `${n(p.reviewsOverdue, "review")} overdue.` : "None overdue.", "reviews");
  const scanIssue = sentence([p.staleHosts && `${n(p.staleHosts, "host")} not scanned in 30 days`, p.credentialedPct < 100 && `${p.credentialedPct}% of hosts scanned with credentials`]);
  add("scans", "Vulnerability scans current and credentialed", "RA-5", !p.scanHosts ? "fail" : scanIssue ? "warn" : "pass",
    !p.scanHosts ? "No vulnerability scan results are imported." : scanIssue || `${n(p.scanHosts, "host")} scanned within 30 days, all with credentials.`, "scans");
  add("poam", "POA&M items on schedule", "CA-5", p.poamLate ? "warn" : "pass",
    p.poamLate ? `${n(p.poamLate, "item")} past ${its(p.poamLate)} scheduled completion.` : `${n(p.poamOpen, "open item")}, none late.`, "poam");
  const riskIssue = sentence([p.riskAcceptancesExpired && `${n(p.riskAcceptancesExpired, "risk acceptance")} expired`, p.riskReviewsOverdue && `${n(p.riskReviewsOverdue, "risk review")} overdue`]);
  add("risk", "Risk acceptances and reviews current", "RA-3, PM-9", riskIssue ? "warn" : "pass", riskIssue || "None expired or overdue.", "risks");

  // 2. Active cyber defense.
  area = AREAS[1];
  const cs = f.cssp;
  add("cssp", "Aligned to a cybersecurity service provider", "DoDI 8530.01", !f.dod ? "na" : cs === "Current" ? "pass" : cs === "Expiring" || cs === "No dates" ? "warn" : "fail",
    !f.dod ? "Not a DoD system." : cs === "Current" ? "Under a current agreement." : cs === "Expiring" ? "The agreement expires within 90 days."
      : cs === "No dates" ? "Aligned, but the agreement's dates are not recorded." : cs === "Expired" ? "The CSSP agreement has expired." : "No CSSP alignment is recorded.", "prepare#registration");
  const late = p.incidentReportsOverdue ?? 0;
  add("incidents", "Incidents reported on time", "IR-6", late ? "fail" : "pass", late ? `${n(late, "incident report")} past ${its(late)} deadline.` : "No incident report is late.", "incidents");
  const kevLate = p.kevOverdue ?? 0, kevOpen = p.kevOpen ?? 0;
  add("kev", "Known exploited vulnerabilities fixed by CISA's due dates", "SI-2; BOD 22-01", kevLate ? "fail" : "pass",
    kevLate ? `${n(kevLate, "finding")} past the KEV due date.` : kevOpen ? `${n(kevOpen, "open KEV finding")}, none past due.` : "No open findings in the KEV catalog.", "scans");
  add("remediation", "Scan findings fixed within their windows", "SI-2", p.vulnOverdue ? "warn" : "pass",
    p.vulnOverdue ? `${n(p.vulnOverdue, "finding")} past ${its(p.vulnOverdue)} remediation window.` : "None past due.", "scans");
  add("endpoint", "Endpoint agent on every host", "SI-4", p.hwNoAgent == null ? "na" : p.hwNoAgent ? "warn" : "pass",
    p.hwNoAgent == null ? "No endpoint security tool data." : p.hwNoAgent ? `${n(p.hwNoAgent, "hardware component")} without a current endpoint agent report.` : "Every hardware component reports to an endpoint agent.", "inventory");
  const noMfa = p.maintNoMfa ?? 0;
  add("maint-mfa", "Remote maintenance with multifactor authentication", "MA-4c; SP 800-171 3.7.5", !f.maintRecords ? "na" : noMfa ? "fail" : "pass",
    !f.maintRecords ? "No maintenance log is kept." : noMfa ? `${n(noMfa, "nonlocal session")} in the last 90 days without multifactor authentication.` : "No nonlocal session in the last 90 days went without multifactor authentication.", "inventory/maintenance");
  add("inventory", "Every host the tools see is in the inventory", "CM-8(3)", p.unmanagedHosts == null ? "na" : p.unmanagedHosts ? "warn" : "pass",
    p.unmanagedHosts == null ? "No security tool host data." : p.unmanagedHosts ? `${n(p.unmanagedHosts, "host")} seen by tools but not in the inventory.` : "None missing from the inventory.", "inventory");

  // 3. Secure software supply chain.
  area = AREAS[2];
  const stale = p.sbomStale ?? 0;
  add("sbom", "SBOMs on file and current", "SR-4; EO 14028", !f.sboms || stale ? "warn" : "pass",
    !f.sboms ? "No SBOM is imported." : stale ? `${n(stale, "SBOM")} more than 180 days old.` : `${n(f.sboms, "SBOM")}, none more than 180 days old.`, "supply-chain");
  const severe = p.sbomSevereOpen ?? 0;
  add("sbom-vulns", "Severe component vulnerabilities tracked", "SR-3, RA-5", severe ? "warn" : "pass",
    severe ? `${n(severe, "critical or high vulnerability", "critical or high vulnerabilities")} in SBOM components with no POA&M item.` : "None untracked.", "supply-chain");
  const banned = p.prohibitedSources ?? 0;
  add("prohibited", "No prohibited sources", "SR-3; FAR 52.204-23, 52.204-25", banned ? "fail" : "pass", banned ? `${n(banned, "component")} from a prohibited source.` : "None found.", "supply-chain");
  const changeIssue = sentence([p.changesEmergencyOverdue && `${n(p.changesEmergencyOverdue, "emergency change")} awaiting approval past the deadline`, p.changesReauth && `${n(p.changesReauth, "change")} needing a reauthorization decision`]);
  add("change", "Changes analyzed and approved before release", "CM-3, CM-4", changeIssue || !f.changes ? "warn" : "pass",
    changeIssue || (f.changes ? `${n(f.changes, "change request")} in the last year, each through security impact analysis.` : "No change requests recorded in the last year; record releases and their security impact analysis."), "monitor#change");
  return out;
}

export function catoSummary(list: CatoCheck[]) {
  const by = (s: CatoStatus) => list.filter((c) => c.status === s).length;
  return {
    pass: by("pass"), warn: by("warn"), fail: by("fail"), na: by("na"),
    areas: AREAS.map((a) => {
      const xs = list.filter((c) => c.area === a && c.status !== "na");
      return { area: a, pass: xs.filter((c) => c.status === "pass").length, of: xs.length, fail: xs.filter((c) => c.status === "fail").length };
    }),
  };
}
