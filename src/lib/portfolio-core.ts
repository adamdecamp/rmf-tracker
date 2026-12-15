// Portfolio report: one row of posture per system, what needs attention, and the roll-up. Pure.
import type { Forecast } from "./assess-schedule-core.ts";

export type PortfolioRow = {
  id: number; name: string; acronym: string | null; disposed: boolean; impact: string | null; ccp: boolean;
  atoStatus: string; atoExpiration: string | null; atoDays: number | null;
  controls: number; implPct: number; assessPct: number; overdueAssessments: number;
  /** Selected controls due for assessment within 30 days (not yet overdue). */
  assessDueSoon?: number;
  /** Selected controls by when they come due (see assess-schedule-core), added up for the portfolio's own card. */
  assessForecast?: Forecast;
  poamOpen: number; poamLate: number; poamHigh: number;
  reviewsTotal: number; reviewsOverdue: number;
  privacy: string; privacyAttention: boolean;
  icActive: number; icNoAgreement: number; icRenewal: number;
  scanHosts: number; scanCat1: number; scanOverdue: number; scanStale: number;
  stigCat1: number; unsupported: number;
  // Registration profile (optional so older callers still type-check)
  classification?: string; nss?: boolean; hva?: boolean; missionCriticality?: string; fisma?: boolean; cloudLevel?: string;
  operatedBy?: string; cssp?: string; csspExpires?: string | null; disn?: string; disnExpires?: string | null; ditprId?: string; inventoryId?: string; regChecks?: Flag[];
  /** Places the system's records disagree with each other (roles, inheritance, privacy, PPSM, POA&M), each a "watch" item. */
  recordChecks?: string[];
  forecastDecision?: string | null; milestonesLate?: number; scheduleFlags?: Flag[];
  kevOpen?: number; kevOverdue?: number;
  /** The control baseline (its ID and name), controls it selects that aren't on the system, and controls assessed less often than an agency baseline (CMS ARS, DHS 4300A) requires. */
  baseline?: string | null | undefined; baselineName?: string; baselineMissing?: number; agencyFreqShort?: number; agencyFreqSource?: string;
  /** Frameworks the system must meet besides its RMF baseline, and where each stands. */
  frameworks?: { label: string; state: string; tone: "ok" | "warn" | "bad" }[];
  /** Conditions of the authorization past due. */
  conditionsOverdue?: number;
  /** Cryptographic uses in service: protecting CUI without FIPS validation, revoked or historical modules, missed post-quantum migrations. */
  crypto?: { cui: number; revoked: number; lapsed: number; pqOverdue: number } | undefined;
  /** Responses to open security directives: overdue or not acknowledged, and reported not met (SI-5). */
  directives?: { late: number; notMet: number } | undefined;
  /** IA products not meeting SA-4(7), and whether NIAP evaluation is required on the system (NSS or DoD). */
  ia?: { notMet: number; required: boolean } | undefined;
  /** PKI certificates in use: expired, and expiring within the warning window (SC-17). */
  certs?: { expired: number; expiring: number } | undefined;
  /** Problems with the facilities a classified system runs in (PE-3). */
  facilityProblems?: number;
  /** Role holders not cleared for a classified system (PS-3, PS-6) and roles held by disabled accounts (PS-4). Counts only. */
  personnel?: { notCleared: number; disabledRoles: number } | undefined;
  /** The control and POA&M checks each system's overview and ConMon posture make, as counts. */
  rmf?: RmfChecks;
};

/** Findings with no open or accepted POA&M item (CA-5) and regressions; inherited controls with a problem at the provider;
 * own controls past their planned implementation date or with none; open POA&M items with an overdue milestone; work
 * needing a new owner; Satisfied controls without current evidence; POA&M risk acceptances expired or with no expiry, and
 * open items scheduled beyond the remediation timeline. */
export type RmfChecks = { otsUntracked: number; regressed: number; inheritProblems: number; implLate: number; implNoDate: number; msOverdue: number; ownerGaps: number; evidenceGaps: number; acceptExpired: number; acceptNoExpiry: number; beyond: number; assessLate?: number };

export type Flag = { level: "red" | "amber"; text: string };

/** What needs attention on a system, most urgent first. Disposed systems need nothing. */
export function flags(r: PortfolioRow): Flag[] {
  if (r.disposed) return [];
  const out: Flag[] = [];
  const red = (text: string) => out.push({ level: "red", text }), amber = (text: string) => out.push({ level: "amber", text });
  const authorized = ["ATO", "ATO with Conditions", "IATT"].includes(r.atoStatus);
  if (authorized && r.atoDays != null && r.atoDays < 0) red(`${r.atoStatus} expired ${-r.atoDays} day(s) ago`);
  else if (authorized && r.atoDays != null && r.atoDays <= 90) red(`${r.atoStatus} expires in ${r.atoDays} day(s)`);
  else if (authorized && r.atoDays != null && r.atoDays <= 180) amber(`${r.atoStatus} expires in ${r.atoDays} day(s)`);
  else if (!authorized && r.atoStatus !== "Decommissioned") amber(/^not authorized$/i.test(r.atoStatus) ? "Not authorized" : `Not authorized (${r.atoStatus})`);
  if (r.conditionsOverdue) red(`${r.conditionsOverdue} condition(s) of the authorization past due`);
  if (r.poamLate) red(`${r.poamLate} POA&M item(s) past scheduled completion`);
  if (r.scanOverdue) red(`${r.scanOverdue} vulnerability(ies) past remediation date${r.scanCat1 ? `; ${r.scanCat1} CAT I instance(s) open` : ""}`);
  else if (r.scanCat1) amber(`${r.scanCat1} CAT I vulnerability instance(s) open`);
  if (r.kevOverdue) red(`${r.kevOverdue} known exploited vulnerabilit${r.kevOverdue === 1 ? "y" : "ies"} past the CISA KEV due date`);
  else if (r.kevOpen) amber(`${r.kevOpen} known exploited vulnerabilit${r.kevOpen === 1 ? "y" : "ies"} open (CISA KEV)`);
  if (r.stigCat1) red(`${r.stigCat1} open CAT I STIG finding(s)`);
  if (r.icNoAgreement) red(`${r.icNoAgreement} interconnection(s) without a signed, current agreement`);
  if (r.directives?.late) red(`${r.directives.late} security directive response(s) overdue or not acknowledged (SI-5)`);
  if (r.ia?.notMet && r.ia.required) red(`${r.ia.notMet} IA product(s) not meeting SA-4(7) NIAP evaluation`);
  if (r.crypto?.cui) red(`${r.crypto.cui} cryptographic use(s) protect CUI without FIPS-validated cryptography`);
  if (r.crypto?.revoked) red(`${r.crypto.revoked} cryptographic module(s) with a revoked CMVP certificate`);
  if (r.certs?.expired) red(`${r.certs.expired} PKI certificate(s) expired`);
  if (r.facilityProblems) red(`${r.facilityProblems} facility problem(s) for a classified system (PE-3)`);
  const k = r.rmf;
  if (k?.otsUntracked) red(`${k.otsUntracked} control(s) Other Than Satisfied with no open POA&M item (CA-5)`);
  if (k?.acceptExpired) red(`${k.acceptExpired} POA&M risk acceptance(s) expired`);
  if (r.personnel?.notCleared) red(`${r.personnel.notCleared} role holder(s) not cleared for the system (PS-3, PS-6)`);
  if (r.baseline === null && r.atoStatus !== "Decommissioned") amber("No control baseline selected (S-1)");
  if (r.baselineMissing) amber(`${r.baselineMissing} control(s) the baseline selects aren't on the system (Select step)`);
  if (r.agencyFreqShort) amber(`${r.agencyFreqShort} control(s) assessed less often than ${r.agencyFreqSource ?? "the agency baseline"} requires`);
  if (r.reviewsOverdue) amber(`${r.reviewsOverdue} recurring test(s) or review(s) overdue`);
  else if (!r.reviewsTotal && r.controls) amber("No recurring tests or reviews tracked");
  if (r.privacyAttention) amber(`Privacy: ${r.privacy}`);
  if (r.icRenewal) amber(`${r.icRenewal} interconnection agreement(s) need renewal or review`);
  if (r.unsupported) amber(`${r.unsupported} component(s) past vendor end of support`);
  if (r.directives?.notMet) amber(`${r.directives.notMet} security directive(s) reported not met (SI-5)`);
  if (r.ia?.notMet && !r.ia.required) amber(`${r.ia.notMet} IA product(s) not meeting SA-4(7) NIAP evaluation`);
  if (r.crypto?.lapsed) amber(`${r.crypto.lapsed} cryptographic module(s) on the CMVP Historical list or past sunset`);
  if (r.crypto?.pqOverdue) amber(`${r.crypto.pqOverdue} post-quantum migration(s) past the planned date`);
  if (r.certs?.expiring) amber(`${r.certs.expiring} PKI certificate(s) expiring within 60 days`);
  if (r.personnel?.disabledRoles) amber(`${r.personnel.disabledRoles} role(s) held by disabled accounts (PS-4)`);
  if (k?.inheritProblems) amber(`${k.inheritProblems} inherited control(s) with a problem at the provider`);
  if (k?.regressed) amber(`${k.regressed} control(s) Satisfied before, now Other Than Satisfied`);
  if (k?.msOverdue) amber(`${k.msOverdue} open POA&M item(s) with an overdue milestone`);
  if (k?.beyond) amber(`${k.beyond} open POA&M item(s) scheduled beyond the remediation timeline`);
  if (k?.acceptNoExpiry) amber(`${k.acceptNoExpiry} POA&M risk acceptance(s) with no expiry`);
  if (k?.implLate) amber(`${k.implLate} control(s) past the planned implementation date`);
  if (k?.implNoDate) amber(`${k.implNoDate} control(s) not implemented with no planned date`);
  if (k?.ownerGaps) amber(`${k.ownerGaps} POA&M item(s) or control(s) needing a new owner`);
  if (k?.assessLate) amber(`${k.assessLate} assessment(s) behind plan or completed with gaps`);
  if (k?.evidenceGaps) amber(`${k.evidenceGaps} control(s) Satisfied without current evidence`);
  if (r.scanStale) amber(`${r.scanStale} host(s) not scanned in 30 days`);
  if (r.overdueAssessments) amber(`${r.overdueAssessments} control(s) due for reassessment`);
  for (const f of r.frameworks ?? []) if (f.tone !== "ok") (f.tone === "bad" ? red : amber)(`${f.label} is required: ${f.state.toLowerCase()}`);
  for (const f of r.scheduleFlags ?? []) out.push({ level: f.level, text: `Schedule: ${f.text}` });
  for (const f of r.regChecks ?? []) out.push({ level: f.level, text: `Registration: ${f.text}` });
  for (const t of r.recordChecks ?? []) amber(`Records: ${t}`);
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1));
}

export function rollup(rows: PortfolioRow[]) {
  const live = rows.filter((r) => !r.disposed);
  const sum = (k: keyof PortfolioRow) => live.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const authorized = live.filter((r) => ["ATO", "ATO with Conditions", "IATT"].includes(r.atoStatus) && (r.atoDays ?? 1) >= 0).length;
  return {
    systems: live.length, disposed: rows.length - live.length, authorized, authorizedPct: live.length ? Math.round((authorized / live.length) * 100) : 0,
    expired: live.filter((r) => r.atoDays != null && r.atoDays < 0 && r.atoStatus !== "Denied").length,
    expiring90: live.filter((r) => r.atoDays != null && r.atoDays >= 0 && r.atoDays <= 90).length,
    expiring180: live.filter((r) => r.atoDays != null && r.atoDays > 90 && r.atoDays <= 180).length,
    poamOpen: sum("poamOpen"), poamLate: sum("poamLate"), poamHigh: sum("poamHigh"),
    reviewsOverdue: sum("reviewsOverdue"), icNoAgreement: sum("icNoAgreement"), scanOverdue: sum("scanOverdue"), scanCat1: sum("scanCat1"), stigCat1: sum("stigCat1"), unsupported: sum("unsupported"),
    privacyAttention: live.filter((r) => r.privacyAttention).length,
    red: live.filter((r) => flags(r).some((f) => f.level === "red")).length,
  };
}

const RMF_CSV: [string, keyof RmfChecks][] = [
  ["Findings Without Open POA&M", "otsUntracked"], ["Controls Regressed", "regressed"], ["Inherited Controls With Provider Problems", "inheritProblems"],
  ["Controls Past Planned Implementation", "implLate"], ["Controls With No Planned Date", "implNoDate"], ["POA&M Items With Overdue Milestones", "msOverdue"],
  ["POA&M Beyond Remediation Timeline", "beyond"], ["Risk Acceptances Expired", "acceptExpired"], ["Risk Acceptances Without Expiry", "acceptNoExpiry"],
  ["Needing a New Owner", "ownerGaps"], ["Satisfied Without Current Evidence", "evidenceGaps"], ["Assessments Behind Plan", "assessLate"],
];

export const CSV_HEAD = ["System", "Acronym", "Impact", "Baseline", "Authorization", "ATO Expires", "Days to Expiry", "Controls", "Implemented %", "Assessed %", "Reassessments Due", "Assessments Due in 30 Days",
  "Open POA&M", "Late POA&M", "High POA&M", "Reviews Tracked", "Reviews Overdue", "Privacy", "Active Interconnections", "Without Agreement", "Agreements Needing Renewal",
  "Scanned Hosts", "Open CAT I Vulns", "Vulns Past Due", "Hosts Not Scanned 30d", "Open CAT I STIG", "Unsupported Components", "Classification", "NSS", "HVA", "Mission Criticality", "FISMA Reportable", "Operated By", "Cloud Level", "CSSP", "CSSP Agreement Expires", "DISN Connection Approval", "DISN Approval Expires", "DITPR ID", "Inventory ID", "Forecast Decision", "Milestones Late", "KEV Open", "KEV Past Due", "Required Frameworks",
  "Certificates Expired", "Certificates Expiring", "Facility Problems", "Role Holders Not Cleared", "Roles Held by Disabled Accounts",
  ...RMF_CSV.map(([h]) => h), "Needs Attention"];

const yn = (b: boolean | undefined) => (b === undefined ? "" : b ? "Yes" : "No");
export function csvRow(r: PortfolioRow): (string | number)[] {
  return [r.name, r.acronym ?? "", r.impact ?? "", r.baselineName ?? "", r.disposed ? "Decommissioned" : r.atoStatus, r.atoExpiration ?? "", r.atoDays ?? "", r.controls, r.implPct, r.assessPct, r.overdueAssessments, r.assessDueSoon ?? 0,
    r.poamOpen, r.poamLate, r.poamHigh, r.reviewsTotal, r.reviewsOverdue, r.privacy, r.icActive, r.icNoAgreement, r.icRenewal,
    r.scanHosts, r.scanCat1, r.scanOverdue, r.scanStale, r.stigCat1, r.unsupported, r.classification ?? "", yn(r.nss), yn(r.hva), r.missionCriticality ?? "", yn(r.fisma), r.operatedBy ?? "", r.cloudLevel ?? "", r.cssp ?? "", r.csspExpires ?? "", r.disn ?? "", r.disnExpires ?? "", r.ditprId ?? "", r.inventoryId ?? "", r.forecastDecision ?? "", r.milestonesLate ?? "", r.kevOpen ?? "", r.kevOverdue ?? "", (r.frameworks ?? []).map((f) => `${f.label}: ${f.state}`).join("; "),
    r.certs?.expired ?? "", r.certs?.expiring ?? "", r.facilityProblems ?? "", r.personnel?.notCleared ?? "", r.personnel?.disabledRoles ?? "", ...RMF_CSV.map(([, k]) => r.rmf?.[k] ?? ""), flags(r).map((f) => f.text).join("; ")];
}

/** A row without what turned-off modules contribute, so flags, totals and the CSV only cover modules in use. */
/** The family a baseline belongs to, for grouping and filtering systems: NIST (Rev. 5), NIST Rev. 4, CNSSI 1253, FedRAMP, DHS 4300A, CMS ARS, or none. */
export const BASELINE_FAMILIES = [
  { id: "nist", name: "NIST SP 800-53B" }, { id: "rev4", name: "NIST Rev. 4" }, { id: "cnssi", name: "CNSSI 1253" },
  { id: "fedramp", name: "FedRAMP" }, { id: "dhs", name: "DHS 4300A" }, { id: "cms", name: "CMS ARS" }, { id: "none", name: "No baseline" },
] as const;
export const baselineFamily = (baseline: string | null | undefined): string => (baseline ? (baseline.split("-")[0] ?? "") : "none");

export function rowForModules(r: PortfolioRow, on: Set<string>): PortfolioRow {
  const x: PortfolioRow = { ...r };
  if (!on.has("scans")) Object.assign(x, { scanHosts: 0, scanCat1: 0, scanOverdue: 0, scanStale: 0, kevOpen: 0, kevOverdue: 0 });
  if (!on.has("stigs")) x.stigCat1 = 0;
  if (!on.has("inventory")) { x.unsupported = 0; x.ia = undefined; }
  if (!on.has("privacy")) Object.assign(x, { privacy: "", privacyAttention: false });
  if (!on.has("crypto")) x.crypto = undefined;
  if (!on.has("directives")) x.directives = undefined;
  if (!on.has("pki")) x.certs = undefined;
  if (!on.has("facilities")) x.facilityProblems = 0;
  if (!on.has("personnel")) x.personnel = undefined;
  if (!on.has("frameworks")) x.frameworks = [];
  return x;
}
