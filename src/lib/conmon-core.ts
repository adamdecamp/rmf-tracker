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
  assessLate?: number; // assessments open past their end date, not started by their start date, or completed with scoped controls left without a result
  evidenceGaps?: number; // own controls assessed Satisfied with no linked artifact or recorded evidence, or only artifacts past review
  ownerGaps?: number; // open POA&M items and controls owned by someone without an active account or a working role here, and High or Very High open items with no owner
  otsUntracked?: number; regressions?: number; // own controls Other Than Satisfied with no open or accepted POA&M item (CA-5), and controls Satisfied before that now aren't
  inheritProblems?: number; // inherited controls withdrawn, not implemented, other than satisfied or overdue at the provider
  implLate?: number; implNoDate?: number; // own controls not yet implemented past their planned date, or with none
  poamAcceptExpired?: number; poamAcceptNoExpiry?: number; poamBeyondTimeline?: number; poamMsOverdue?: number; // open items with a milestone past due; POA&M risk acceptances expired or with no expiry, and open items scheduled beyond the remediation timeline
  changesReauth?: number; changesEmergencyOverdue?: number; controlsChanged?: number;
  evidenceOverdue?: number;
  csspExpired?: number; csspExpiring?: number;
  connectionExpired?: number; connectionExpiring?: number; // DISN ATC or IATC
  milestonesLate?: number;
  kevOpen?: number; kevOverdue?: number;
  artifactsOverdue?: number;
  cryptoCui?: number; cryptoRevoked?: number; cryptoLapsed?: number; cryptoPqOverdue?: number;
  conditionsOverdue?: number; conditionsSoon?: number; // conditions of the authorization (ATO with conditions) past due, or due within 14 days (CONDITION_LEAD_DAYS)
  icNoAgreement?: number; icRenewal?: number; // interconnections (CA-3) with no signed or an expired agreement, and those expiring or due for review
  stigCat1?: number; stigNotReviewed?: number; // STIG checklist rules: CAT I open, and rules not yet reviewed (CM-6); with the STIG module on
  ppsmUndeclared?: number; ppsmRed?: number; // ports seen in scans that the PPSM registry doesn't declare, and registered ports the CAL rates Red (CM-7); with the PPSM module on
  pentestOverdue?: number; pentestUntracked?: number; // no completed penetration test, or the last one older than the frequency (1 or 0), and open findings not on the POA&M (CA-8); with the module on
  privacyNotApproved?: number; privacyReviewOverdue?: number; // a PIA required and not approved, or past its review date (1 or 0); with the privacy module on
  directivesOverdue?: number; directivesNotMet?: number; // security directives (SI-5); absent in older snapshots
  sbomStale?: number; // SBOMs more than 180 days old
  maintAttention?: number; maintNoMfa?: number; // maintenance records needing attention, and nonlocal sessions without MFA in the last 90 days
  iaNotMet?: number; iaRequired?: number; // IA products not meeting SA-4(7), and whether NIAP evaluation is required (1) or recommended (0)
  certExpired?: number; certExpiring?: number; // PKI certificates in use expired, or expiring within 60 days (SC-17)
  facilityProblems?: number; facilityReviewsDue?: number; // facility problems for a classified system, and approval reviews due within 90 days (PE-3)
  notCleared?: number; disabledRoles?: number; // role holders not cleared for a classified system (PS-3, PS-6), and roles held by disabled accounts (PS-4)
  // Security tools (integration layer); absent for systems without tool data and in older snapshots
  toolCat1Open?: number; toolOverdue?: number; toolKevOverdue?: number; alertsUntriaged?: number; connectorsFailing?: number;
  unmanagedHosts?: number; hwNoVulnScan?: number; hwNoAgent?: number | undefined;
};
export type Activity = {
  scans: number; scannedHosts: number;
  poamOpened: number; poamOpenedHigh: number; poamClosed: number;
  milestonesDone: number; milestonesMissed: number;
  controlsAssessed: number; controlsOts: number;
  reviewsDone: number; changes: number; changesReauth: number;
  incidentsDetected?: number; incidentsClosed?: number;
  toolFindingsNew?: number; toolFindingsVerified?: number; alertsEscalated?: number; connectorRunsFailed?: number;
  conditionsMet?: number; agreementsSigned?: number; agreementsReviewed?: number; // added with the authorization measures; absent in older reports
  stigImports?: number; piaApproved?: number; // with the STIG and privacy modules on
  pentestReports?: number; irExercises?: number; // penetration test reports received, and incident response tests and exercises held; with their modules on
};

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthOf = (d: Date) => d.toISOString().slice(0, 7);

/** [first day, first day of the next month) as YYYY-MM-DD, for text comparison with stored dates and timestamps. */
export function monthBounds(month: string) {
  const [y = NaN, m = NaN] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${next}-01` };
}

/** The n months ending with `month`, oldest first. */
export function monthsBack(month: string, n: number) {
  let [y = NaN, m = NaN] = month.split("-").map(Number);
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
  if (p.toolKevOverdue) red(`${p.toolKevOverdue} known exploited vulnerabilit${p.toolKevOverdue === 1 ? "y" : "ies"} from security tools past the BOD 22-01 due date`);
  if (p.connectorsFailing) red(`${p.connectorsFailing} security tool connector${p.connectorsFailing === 1 ? " is" : "s are"} failing, so tool data may be out of date`);
  if (p.vulnOverdue) red(`${p.vulnOverdue} vulnerabilit${p.vulnOverdue === 1 ? "y" : "ies"} past remediation date`);
  if (p.cat1) red(`${p.cat1} CAT I vulnerability instance${p.cat1 === 1 ? "" : "s"} open`);
  if (p.toolCat1Open) red(`${p.toolCat1Open} open CAT I finding${p.toolCat1Open === 1 ? "" : "s"} from security tools`);
  if (p.toolOverdue) red(`${p.toolOverdue} security tool finding${p.toolOverdue === 1 ? "" : "s"} past due`);
  if (p.incidentReportsOverdue) red(`${p.incidentReportsOverdue} incident report${p.incidentReportsOverdue === 1 ? "" : "s"} overdue (IR-6)`);
  if (p.prohibitedSources) red(`${p.prohibitedSources} item${p.prohibitedSources === 1 ? "" : "s"} from a prohibited source (SR-3)`);
  if (p.cryptoCui) red(`${p.cryptoCui} cryptographic use${p.cryptoCui === 1 ? "" : "s"} protect${p.cryptoCui === 1 ? "s" : ""} CUI without FIPS-validated cryptography (SC-13, 3.13.11)`);
  if (p.cryptoRevoked) red(`${p.cryptoRevoked} cryptographic module${p.cryptoRevoked === 1 ? "" : "s"} with a revoked CMVP certificate`);
  if (p.directivesOverdue) red(`${p.directivesOverdue} security directive response${p.directivesOverdue === 1 ? "" : "s"} overdue or not acknowledged (SI-5)`);
  if (p.conditionsOverdue) red(`${p.conditionsOverdue} condition${p.conditionsOverdue === 1 ? "" : "s"} of the authorization past due`);
  if (p.icNoAgreement) red(`${p.icNoAgreement} interconnection${p.icNoAgreement === 1 ? "" : "s"} without a signed, current agreement (CA-3)`);
  if (p.stigCat1) red(`${p.stigCat1} STIG CAT I rule${p.stigCat1 === 1 ? "" : "s"} open (CM-6)`);
  if (p.privacyNotApproved) red("Privacy impact assessment required and not approved (E-Government Act, PT-5)");
  if (p.certExpired) red(`${p.certExpired} PKI certificate${p.certExpired === 1 ? "" : "s"} expired (SC-17)`);
  if (p.facilityProblems) red(`${p.facilityProblems} facility problem${p.facilityProblems === 1 ? "" : "s"} for a classified system (PE-3)`);
  if (p.notCleared) red(`${p.notCleared} role holder${p.notCleared === 1 ? "" : "s"} not cleared for the system (PS-3, PS-6)`);
  if (p.iaNotMet && p.iaRequired) red(`${p.iaNotMet} IA product${p.iaNotMet === 1 ? "" : "s"} not meeting SA-4(7) NIAP evaluation (CNSSP 11)`);
  if (p.otsUntracked) red(`${p.otsUntracked} control${p.otsUntracked === 1 ? "" : "s"} assessed Other Than Satisfied with no open POA&M item`);
  if (p.poamAcceptExpired) red(`${p.poamAcceptExpired} POA&M risk acceptance${p.poamAcceptExpired === 1 ? "" : "s"} expired`);
  if (p.riskAcceptancesExpired) red(`${p.riskAcceptancesExpired} risk acceptance${p.riskAcceptancesExpired === 1 ? "" : "s"} expired`);
  if (p.changesReauth) red(`${p.changesReauth} approved change${p.changesReauth === 1 ? "" : "s"} require${p.changesReauth === 1 ? "s" : ""} reauthorization`);
  if (p.changesEmergencyOverdue) red(`${p.changesEmergencyOverdue} emergency change${p.changesEmergencyOverdue === 1 ? "" : "s"} implemented without approval past the deadline`);
  if (p.poamLate) red(`${p.poamLate} POA&M item${p.poamLate === 1 ? "" : "s"} past scheduled completion`);
  if (p.scanHosts === 0) red("No current vulnerability scan results");
  else if (p.staleHosts) amber(`${p.staleHosts} host${p.staleHosts === 1 ? "" : "s"} not scanned in 30 days`);
  if (p.scanHosts && p.credentialedPct < 90) amber(`Only ${p.credentialedPct}% of hosts scanned with credentials`);
  if (p.unmanagedHosts) amber(`${p.unmanagedHosts} host${p.unmanagedHosts === 1 ? "" : "s"} seen by scans or security tools but not in the inventory (CM-8(3))`);
  if (p.hwNoVulnScan) amber(`${p.hwNoVulnScan} inventoried host${p.hwNoVulnScan === 1 ? "" : "s"} with no vulnerability scan in 30 days`);
  if (p.hwNoAgent) amber(`${p.hwNoAgent} inventoried host${p.hwNoAgent === 1 ? "" : "s"} with no endpoint agent seen in 30 days`);
  if (p.alertsUntriaged) amber(`${p.alertsUntriaged} high or critical alert${p.alertsUntriaged === 1 ? "" : "s"} open more than a day, neither escalated nor closed`);
  if (p.poamAcceptNoExpiry) amber(`${p.poamAcceptNoExpiry} POA&M risk acceptance${p.poamAcceptNoExpiry === 1 ? "" : "s"} with no expiry date`);
  if (p.assessLate) amber(`${p.assessLate} assessment${p.assessLate === 1 ? "" : "s"} behind plan or completed with gaps`);
  if (p.evidenceGaps) amber(`${p.evidenceGaps} control${p.evidenceGaps === 1 ? "" : "s"} assessed Satisfied without current evidence`);
  if (p.ownerGaps) amber(`${p.ownerGaps} POA&M item${p.ownerGaps === 1 ? "" : "s"} or control${p.ownerGaps === 1 ? "" : "s"} needing a new owner`);
  if (p.poamMsOverdue) amber(`${p.poamMsOverdue} open POA&M item${p.poamMsOverdue === 1 ? "" : "s"} with an overdue milestone`);
  if (p.poamBeyondTimeline) amber(`${p.poamBeyondTimeline} open POA&M item${p.poamBeyondTimeline === 1 ? "" : "s"} scheduled beyond the remediation timeline`);
  if (p.poamOver180) amber(`${p.poamOver180} POA&M item${p.poamOver180 === 1 ? "" : "s"} open more than 180 days`);
  if (p.regressions) amber(`${p.regressions} control${p.regressions === 1 ? "" : "s"} assessed Satisfied before now Other Than Satisfied`);
  if (p.inheritProblems) amber(`${p.inheritProblems} inherited control${p.inheritProblems === 1 ? " has" : "s have"} a problem at the common control provider`);
  if (p.implLate) amber(`${p.implLate} control${p.implLate === 1 ? "" : "s"} past the planned implementation date`);
  if (p.implNoDate) amber(`${p.implNoDate} control${p.implNoDate === 1 ? "" : "s"} not yet implemented with no planned date`);
  if (p.overdueAssessments) amber(`${p.overdueAssessments} control${p.overdueAssessments === 1 ? "" : "s"} overdue for reassessment`);
  if (p.openIncidents) amber(`${p.openIncidents} incident${p.openIncidents === 1 ? "" : "s"} still being handled`);
  if (p.sbomSevereOpen) amber(`${p.sbomSevereOpen} critical or high SBOM vulnerabilit${p.sbomSevereOpen === 1 ? "y" : "ies"} open and not on a POA&M`);
  if (p.risksHigh) amber(`${p.risksHigh} open High or Very High risk${p.risksHigh === 1 ? "" : "s"} in the risk register`);
  if (p.riskReviewsOverdue) amber(`${p.riskReviewsOverdue} risk review${p.riskReviewsOverdue === 1 ? "" : "s"} overdue (RA-3)`);
  if (p.csspExpired) red("CSSP agreement expired (DoDI 8530.01)");
  if (p.csspExpiring) amber("CSSP agreement expires within 90 days");
  if (p.connectionExpired) red("DISN connection approval (ATC or IATC) expired");
  if (p.connectionExpiring) amber("DISN connection approval (ATC or IATC) expires within 90 days");
  if (p.milestonesLate) amber(`${p.milestonesLate} RMF schedule milestone${p.milestonesLate === 1 ? "" : "s"} late`);
  if (p.artifactsOverdue) amber(`${p.artifactsOverdue} artifact${p.artifactsOverdue === 1 ? "" : "s"} past review date`);
  if (p.evidenceOverdue) amber(`${p.evidenceOverdue} evidence request${p.evidenceOverdue === 1 ? "" : "s"} overdue`);
  if (p.controlsChanged) amber(`${p.controlsChanged} control${p.controlsChanged === 1 ? "" : "s"} changed and awaiting reassessment`);
  if (p.cryptoLapsed) amber(`${p.cryptoLapsed} cryptographic module${p.cryptoLapsed === 1 ? "" : "s"} on the CMVP Historical list or past sunset`);
  if (p.cryptoPqOverdue) amber(`${p.cryptoPqOverdue} post-quantum migration${p.cryptoPqOverdue === 1 ? "" : "s"} past the planned date`);
  if (p.maintNoMfa) red(`${p.maintNoMfa} nonlocal maintenance session${p.maintNoMfa === 1 ? "" : "s"} in the last 90 days without multifactor authentication (MA-4c)`);
  if (p.maintAttention) amber(`${p.maintAttention} maintenance record${p.maintAttention === 1 ? " needs" : "s need"} attention (MA-2, MA-5)`);
  if (p.sbomStale) amber(`${p.sbomStale} SBOM${p.sbomStale === 1 ? "" : "s"} more than 180 days old (SR-4)`);
  if (p.conditionsSoon) amber(`${p.conditionsSoon} condition${p.conditionsSoon === 1 ? "" : "s"} of the authorization due within 14 days`);
  if (p.icRenewal) amber(`${p.icRenewal} interconnection agreement${p.icRenewal === 1 ? "" : "s"} expiring or due for review`);
  if (p.stigNotReviewed) amber(`${p.stigNotReviewed} STIG rule${p.stigNotReviewed === 1 ? "" : "s"} not yet reviewed`);
  if (p.ppsmUndeclared) amber(`${p.ppsmUndeclared} port${p.ppsmUndeclared === 1 ? "" : "s"} seen in scans but not in the PPSM registry (CM-7)`);
  if (p.ppsmRed) amber(`${p.ppsmRed} registered port${p.ppsmRed === 1 ? "" : "s"} rated Red on the CAL`);
  if (p.privacyReviewOverdue) amber("Privacy impact assessment past its review date");
  if (p.pentestOverdue) amber("Penetration test overdue or never done (CA-8)");
  if (p.pentestUntracked) amber(`${p.pentestUntracked} open penetration test finding${p.pentestUntracked === 1 ? "" : "s"} not on the POA&M (CA-5)`);
  if (p.certExpiring) amber(`${p.certExpiring} PKI certificate${p.certExpiring === 1 ? "" : "s"} expiring within 60 days`);
  if (p.facilityReviewsDue) amber(`${p.facilityReviewsDue} facility approval review${p.facilityReviewsDue === 1 ? "" : "s"} due within 90 days`);
  if (p.disabledRoles) amber(`${p.disabledRoles} role${p.disabledRoles === 1 ? "" : "s"} held by disabled accounts (PS-4)`);
  if (p.iaNotMet && !p.iaRequired) amber(`${p.iaNotMet} IA product${p.iaNotMet === 1 ? "" : "s"} not meeting SA-4(7) NIAP evaluation`);
  if (p.directivesNotMet) amber(`${p.directivesNotMet} security directive${p.directivesNotMet === 1 ? "" : "s"} reported not met (SI-5)`);
  if (p.contingencyGaps) amber(`${p.contingencyGaps} contingency plan gap${p.contingencyGaps === 1 ? "" : "s"} (CP-2, CP-4)`);
  if (p.reviewsOverdue) amber(`${p.reviewsOverdue} recurring test${p.reviewsOverdue === 1 ? "" : "s"} or review${p.reviewsOverdue === 1 ? "" : "s"} overdue`);
  return out;
}

export const POSTURE_ROWS: { key: keyof Posture; label: string }[] = [
  { key: "assessPct", label: "Controls assessed satisfied (%)" }, { key: "overdueAssessments", label: "Controls overdue for reassessment" },
  { key: "otsUntracked", label: "Controls Other Than Satisfied with no open POA&M item" }, { key: "regressions", label: "Controls Satisfied before, now Other Than Satisfied" }, { key: "inheritProblems", label: "Inherited controls with a problem at the provider" }, { key: "implLate", label: "Controls past planned implementation date" }, { key: "implNoDate", label: "Controls not implemented, no planned date" },
  { key: "poamOpen", label: "Open POA&M items" }, { key: "poamHigh", label: "Open High / Very High POA&M items" }, { key: "poamLate", label: "POA&M items past scheduled completion" }, { key: "poamOver180", label: "POA&M items open > 180 days" },
  { key: "poamBeyondTimeline", label: "POA&M items scheduled beyond the remediation timeline" }, { key: "poamMsOverdue", label: "Open POA&M items with an overdue milestone" }, { key: "ownerGaps", label: "POA&M items and controls needing a new owner" }, { key: "evidenceGaps", label: "Controls Satisfied without current evidence" }, { key: "assessLate", label: "Assessments behind plan or completed with gaps" }, { key: "poamAcceptExpired", label: "POA&M risk acceptances expired" }, { key: "poamAcceptNoExpiry", label: "POA&M risk acceptances with no expiry" },
  { key: "cat1", label: "CAT I vulnerability instances" }, { key: "cat2", label: "CAT II vulnerability instances" }, { key: "cat3", label: "CAT III vulnerability instances" }, { key: "vulnOverdue", label: "Vulnerabilities past remediation date" },
  { key: "scanHosts", label: "Hosts with current scan results" }, { key: "credentialedPct", label: "Hosts scanned with credentials (%)" }, { key: "staleHosts", label: "Hosts not scanned in 30 days" },
  { key: "reviewsOverdue", label: "Recurring tests and reviews overdue" },
  { key: "openIncidents", label: "Incidents still being handled" }, { key: "incidentReportsOverdue", label: "Incident reports overdue" },
  { key: "contingencyGaps", label: "Contingency plan gaps" },
  { key: "prohibitedSources", label: "Items from prohibited sources" }, { key: "sbomSevereOpen", label: "Critical / high SBOM vulnerabilities not on a POA&M" },
  { key: "risksHigh", label: "Open High / Very High risks" }, { key: "riskAcceptancesExpired", label: "Risk acceptances expired" }, { key: "riskReviewsOverdue", label: "Risk reviews overdue" },
  { key: "changesReauth", label: "Changes requiring reauthorization" }, { key: "changesEmergencyOverdue", label: "Emergency changes awaiting approval past the deadline" }, { key: "controlsChanged", label: "Controls changed, awaiting reassessment" },
  { key: "evidenceOverdue", label: "Evidence requests overdue" },
  { key: "csspExpired", label: "CSSP agreement expired" }, { key: "connectionExpired", label: "DISN connection approval expired" },
  { key: "milestonesLate", label: "Schedule milestones late" },
  { key: "kevOverdue", label: "CISA KEV past due" },
  { key: "artifactsOverdue", label: "Artifacts past review date" },
  { key: "cryptoCui", label: "Cryptography protecting CUI without FIPS validation" }, { key: "cryptoRevoked", label: "Cryptographic modules with revoked certificates" },
  { key: "cryptoLapsed", label: "Cryptographic modules historical or past sunset" }, { key: "cryptoPqOverdue", label: "Post-quantum migrations past due" },
  { key: "conditionsOverdue", label: "Conditions of the authorization past due" }, { key: "conditionsSoon", label: "Conditions of the authorization due within 14 days" },
  { key: "icNoAgreement", label: "Interconnections without a signed, current agreement" }, { key: "icRenewal", label: "Interconnection agreements expiring or due for review" },
  { key: "stigCat1", label: "STIG CAT I rules open" }, { key: "stigNotReviewed", label: "STIG rules not reviewed" },
  { key: "ppsmUndeclared", label: "Ports seen in scans, not in the PPSM registry" }, { key: "ppsmRed", label: "Registered ports rated Red on the CAL" },
  { key: "privacyNotApproved", label: "PIA required, not approved" }, { key: "privacyReviewOverdue", label: "PIA past its review date" },
  { key: "pentestOverdue", label: "Penetration test overdue" }, { key: "pentestUntracked", label: "Penetration test findings not on the POA&M" },
  { key: "certExpired", label: "PKI certificates expired" }, { key: "certExpiring", label: "PKI certificates expiring within 60 days" },
  { key: "facilityProblems", label: "Facility problems (classified systems)" }, { key: "facilityReviewsDue", label: "Facility approval reviews due within 90 days" },
  { key: "notCleared", label: "Role holders not cleared for the system" }, { key: "disabledRoles", label: "Roles held by disabled accounts" },
  { key: "iaNotMet", label: "IA products not meeting SA-4(7)" }, { key: "sbomStale", label: "SBOMs more than 180 days old" }, { key: "maintAttention", label: "Maintenance records needing attention" }, { key: "maintNoMfa", label: "Nonlocal maintenance without MFA (90 days)" },
  { key: "directivesOverdue", label: "Security directive responses overdue or not acknowledged" }, { key: "directivesNotMet", label: "Security directives reported not met" },
  { key: "toolCat1Open", label: "Open CAT I findings from security tools" }, { key: "toolOverdue", label: "Security tool findings past due" }, { key: "toolKevOverdue", label: "Security tool KEV findings past due" },
  { key: "alertsUntriaged", label: "High / critical alerts untriaged over a day" }, { key: "connectorsFailing", label: "Security tool connectors failing" },
  { key: "unmanagedHosts", label: "Hosts seen by tools, not in inventory" }, { key: "hwNoVulnScan", label: "Inventoried hosts not scanned in 30 days (any tool)" }, { key: "hwNoAgent", label: "Inventoried hosts without an endpoint agent in 30 days" },
];

export const ACTIVITY_ROWS: { key: keyof Activity; label: string }[] = [
  { key: "scans", label: "Scan results imported" }, { key: "scannedHosts", label: "Hosts in those scans" },
  { key: "poamOpened", label: "POA&M items opened" }, { key: "poamOpenedHigh", label: "of which High / Very High" }, { key: "poamClosed", label: "POA&M items closed" },
  { key: "milestonesDone", label: "Milestones completed" }, { key: "milestonesMissed", label: "Milestones due this month and not completed" },
  { key: "controlsAssessed", label: "Control assessment results recorded" }, { key: "controlsOts", label: "of which Other Than Satisfied" },
  { key: "reviewsDone", label: "Recurring tests and reviews completed" }, { key: "changes", label: "Changes recorded" }, { key: "changesReauth", label: "Changes flagged for reauthorization" },
  { key: "incidentsDetected", label: "Incidents and events detected" }, { key: "incidentsClosed", label: "Incidents closed" },
  { key: "toolFindingsNew", label: "New findings from security tools" }, { key: "toolFindingsVerified", label: "Security tool findings verified closed" },
  { key: "alertsEscalated", label: "Security tool alerts escalated to incidents" }, { key: "connectorRunsFailed", label: "Failed connector syncs or imports" },
  { key: "conditionsMet", label: "Conditions of the authorization met" },
  { key: "agreementsSigned", label: "Interconnection agreements signed" }, { key: "agreementsReviewed", label: "Interconnection agreements reviewed" },
  { key: "stigImports", label: "STIG checklists imported" }, { key: "piaApproved", label: "Privacy impact assessment approved" },
  { key: "pentestReports", label: "Penetration test reports received" }, { key: "irExercises", label: "Incident response tests and exercises" },
];
