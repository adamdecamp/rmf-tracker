// Continuous monitoring reporting (CA-7, PM-31): monthly posture snapshots, activity, trends and concerns. Pure.

export type Posture = {
  atoStatus: string; atoDays: number | null;
  controls: number; assessPct: number; overdueAssessments: number;
  poamOpen: number; poamHigh: number; poamLate: number; poamOver180: number;
  cat1: number; cat2: number; cat3: number; vulnOverdue: number;
  scanHosts: number; credentialedPct: number; staleHosts: number;
  reviewsOverdue: number;
  openIncidents?: number; incidentReportsOverdue?: number; // added with incident tracking; absent in older snapshots
  contingencyGaps?: number;
  prohibitedSources?: number; sbomSevereOpen?: number;
  risksHigh?: number; riskAcceptancesExpired?: number; riskReviewsOverdue?: number;
  changesReauth?: number; changesEmergencyOverdue?: number; controlsChanged?: number;
  evidenceOverdue?: number;
  csspExpired?: number; csspExpiring?: number;
  milestonesLate?: number;
  kevOpen?: number; kevOverdue?: number;
  artifactsOverdue?: number;
};
export type Activity = {
  scans: number; scannedHosts: number;
  poamOpened: number; poamOpenedHigh: number; poamClosed: number;
  milestonesDone: number; milestonesMissed: number;
  controlsAssessed: number; controlsOts: number;
  reviewsDone: number; changes: number; changesReauth: number;
  incidentsDetected?: number; incidentsClosed?: number;
};

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthOf = (d: Date) => d.toISOString().slice(0, 7);

/** [first day, first day of the next month) as YYYY-MM-DD, for text comparison with stored dates and timestamps. */
export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${next}-01` };
}

/** The n months ending with `month`, oldest first. */
export function monthsBack(month: string, n: number) {
  let [y, m] = month.split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i++) { out.unshift(`${y}-${String(m).padStart(2, "0")}`); m--; if (!m) { m = 12; y--; } }
  return out;
}

export const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Lower is better for every tracked measure except these. */
const HIGHER_IS_BETTER = new Set<keyof Posture>(["assessPct", "credentialedPct", "scanHosts", "controls"]);
export type Trend = { dir: "up" | "down" | "same" | "new"; good: boolean | null; delta: number };

export function trend(prev: Posture | null | undefined, cur: Posture, key: keyof Posture): Trend {
  const a = prev?.[key], b = cur[key];
  if (typeof b !== "number") return { dir: "same", good: null, delta: 0 };
  if (typeof a !== "number") return { dir: "new", good: null, delta: 0 };
  const delta = b - a;
  if (!delta) return { dir: "same", good: null, delta: 0 };
  const better = HIGHER_IS_BETTER.has(key) ? delta > 0 : delta < 0;
  return { dir: delta > 0 ? "up" : "down", good: better, delta };
}

/** Plain-language concerns for the AO, most serious first. */
export function concerns(p: Posture): { level: "red" | "amber"; text: string }[] {
  const out: { level: "red" | "amber"; text: string }[] = [];
  const red = (text: string) => out.push({ level: "red", text }), amber = (text: string) => out.push({ level: "amber", text });
  const authorized = ["ATO", "ATO with Conditions", "IATT"].includes(p.atoStatus);
  if (authorized && p.atoDays != null && p.atoDays < 0) red(`Authorization expired ${-p.atoDays} days ago`);
  else if (authorized && p.atoDays != null && p.atoDays <= 90) red(`Authorization expires in ${p.atoDays} days`);
  else if (authorized && p.atoDays != null && p.atoDays <= 180) amber(`Authorization expires in ${p.atoDays} days`);
  if (p.kevOverdue) red(`${p.kevOverdue} known exploited vulnerabilit${p.kevOverdue === 1 ? "y" : "ies"} past the CISA KEV due date (BOD 22-01)`);
  else if (p.kevOpen) amber(`${p.kevOpen} known exploited vulnerabilit${p.kevOpen === 1 ? "y" : "ies"} open (CISA KEV)`);
  if (p.vulnOverdue) red(`${p.vulnOverdue} vulnerabilit${p.vulnOverdue === 1 ? "y" : "ies"} past remediation date`);
  if (p.cat1) red(`${p.cat1} CAT I vulnerability instance${p.cat1 === 1 ? "" : "s"} open`);
  if (p.incidentReportsOverdue) red(`${p.incidentReportsOverdue} incident report${p.incidentReportsOverdue === 1 ? "" : "s"} overdue (IR-6)`);
  if (p.prohibitedSources) red(`${p.prohibitedSources} item${p.prohibitedSources === 1 ? "" : "s"} from a prohibited source (SR-3)`);
  if (p.riskAcceptancesExpired) red(`${p.riskAcceptancesExpired} risk acceptance${p.riskAcceptancesExpired === 1 ? "" : "s"} expired`);
  if (p.changesReauth) red(`${p.changesReauth} approved change${p.changesReauth === 1 ? "" : "s"} require${p.changesReauth === 1 ? "s" : ""} reauthorization`);
  if (p.changesEmergencyOverdue) red(`${p.changesEmergencyOverdue} emergency change${p.changesEmergencyOverdue === 1 ? "" : "s"} implemented without approval past the deadline`);
  if (p.poamLate) red(`${p.poamLate} POA&M item${p.poamLate === 1 ? "" : "s"} past scheduled completion`);
  if (p.scanHosts === 0) red("No current vulnerability scan results");
  else if (p.staleHosts) amber(`${p.staleHosts} host${p.staleHosts === 1 ? "" : "s"} not scanned in 30 days`);
  if (p.scanHosts && p.credentialedPct < 90) amber(`Only ${p.credentialedPct}% of hosts scanned with credentials`);
  if (p.poamOver180) amber(`${p.poamOver180} POA&M item${p.poamOver180 === 1 ? "" : "s"} open more than 180 days`);
  if (p.overdueAssessments) amber(`${p.overdueAssessments} control${p.overdueAssessments === 1 ? "" : "s"} overdue for reassessment`);
  if (p.openIncidents) amber(`${p.openIncidents} incident${p.openIncidents === 1 ? "" : "s"} still being handled`);
  if (p.sbomSevereOpen) amber(`${p.sbomSevereOpen} critical or high SBOM vulnerabilit${p.sbomSevereOpen === 1 ? "y" : "ies"} open and not on a POA&M`);
  if (p.risksHigh) amber(`${p.risksHigh} open High or Very High risk${p.risksHigh === 1 ? "" : "s"} in the risk register`);
  if (p.riskReviewsOverdue) amber(`${p.riskReviewsOverdue} risk review${p.riskReviewsOverdue === 1 ? "" : "s"} overdue (RA-3)`);
  if (p.csspExpired) red("CSSP agreement expired (DoDI 8530.01)");
  if (p.csspExpiring) amber("CSSP agreement expires within 90 days");
  if (p.milestonesLate) amber(`${p.milestonesLate} RMF schedule milestone${p.milestonesLate === 1 ? "" : "s"} late`);
  if (p.artifactsOverdue) amber(`${p.artifactsOverdue} artifact${p.artifactsOverdue === 1 ? "" : "s"} past review date`);
  if (p.evidenceOverdue) amber(`${p.evidenceOverdue} evidence request${p.evidenceOverdue === 1 ? "" : "s"} overdue`);
  if (p.controlsChanged) amber(`${p.controlsChanged} control${p.controlsChanged === 1 ? "" : "s"} changed and awaiting reassessment`);
  if (p.contingencyGaps) amber(`${p.contingencyGaps} contingency plan gap${p.contingencyGaps === 1 ? "" : "s"} (CP-2, CP-4)`);
  if (p.reviewsOverdue) amber(`${p.reviewsOverdue} recurring test${p.reviewsOverdue === 1 ? "" : "s"} or review${p.reviewsOverdue === 1 ? "" : "s"} overdue`);
  return out;
}

export const POSTURE_ROWS: { key: keyof Posture; label: string }[] = [
  { key: "assessPct", label: "Controls assessed satisfied (%)" }, { key: "overdueAssessments", label: "Controls overdue for reassessment" },
  { key: "poamOpen", label: "Open POA&M items" }, { key: "poamHigh", label: "Open High / Very High POA&M items" }, { key: "poamLate", label: "POA&M items past scheduled completion" }, { key: "poamOver180", label: "POA&M items open > 180 days" },
  { key: "cat1", label: "CAT I vulnerability instances" }, { key: "cat2", label: "CAT II vulnerability instances" }, { key: "cat3", label: "CAT III vulnerability instances" }, { key: "vulnOverdue", label: "Vulnerabilities past remediation date" },
  { key: "scanHosts", label: "Hosts with current scan results" }, { key: "credentialedPct", label: "Hosts scanned with credentials (%)" }, { key: "staleHosts", label: "Hosts not scanned in 30 days" },
  { key: "reviewsOverdue", label: "Recurring tests and reviews overdue" },
  { key: "openIncidents", label: "Incidents still being handled" }, { key: "incidentReportsOverdue", label: "Incident reports overdue" },
  { key: "contingencyGaps", label: "Contingency plan gaps" },
  { key: "prohibitedSources", label: "Items from prohibited sources" }, { key: "sbomSevereOpen", label: "Critical / high SBOM vulnerabilities not on a POA&M" },
  { key: "risksHigh", label: "Open High / Very High risks" }, { key: "riskAcceptancesExpired", label: "Risk acceptances expired" }, { key: "riskReviewsOverdue", label: "Risk reviews overdue" },
  { key: "changesReauth", label: "Changes requiring reauthorization" }, { key: "changesEmergencyOverdue", label: "Emergency changes awaiting approval past the deadline" }, { key: "controlsChanged", label: "Controls changed, awaiting reassessment" },
  { key: "evidenceOverdue", label: "Evidence requests overdue" },
  { key: "csspExpired", label: "CSSP agreement expired" },
  { key: "milestonesLate", label: "Schedule milestones late" },
  { key: "kevOverdue", label: "CISA KEV past due" },
  { key: "artifactsOverdue", label: "Artifacts past review date" },
];

export const ACTIVITY_ROWS: { key: keyof Activity; label: string }[] = [
  { key: "scans", label: "Scan results imported" }, { key: "scannedHosts", label: "Hosts in those scans" },
  { key: "poamOpened", label: "POA&M items opened" }, { key: "poamOpenedHigh", label: "of which High / Very High" }, { key: "poamClosed", label: "POA&M items closed" },
  { key: "milestonesDone", label: "Milestones completed" }, { key: "milestonesMissed", label: "Milestones due this month and not completed" },
  { key: "controlsAssessed", label: "Control assessment results recorded" }, { key: "controlsOts", label: "of which Other Than Satisfied" },
  { key: "reviewsDone", label: "Recurring tests and reviews completed" }, { key: "changes", label: "Changes recorded" }, { key: "changesReauth", label: "Changes flagged for reauthorization" },
  { key: "incidentsDetected", label: "Incidents and events detected" }, { key: "incidentsClosed", label: "Incidents closed" },
];
