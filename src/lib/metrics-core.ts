// Organization security metrics (FISMA-style): roll per-system facts up into counts and percentages, and compare with a
// saved snapshot. Pure.

import { LONG_OPEN_DAYS, type IncidentFacts } from "./incident-core.ts";
import type { PoamFacts } from "./poam-org-core.ts";

export type SysFacts = {
  impact: string | null; authorized: boolean; atoDays: number | null; notAuthorized: boolean; hva: boolean; nss: boolean; cloud: boolean; fisma: boolean;
  /** Who operates the system ("" when not recorded). */
  operatedBy?: string;
  /** DoD systems: aligned to a CSSP under a current agreement; on NIPRNet or SIPRNet, with a current ATC or IATC. */
  dod?: { csspCurrent: boolean; disn: boolean; disnCurrent: boolean } | undefined;
  /** Maintenance log: records, those needing attention, and nonlocal sessions in the last 90 days without multifactor authentication. */
  maint?: { records: number; attention: number; noMfa90: number };
  assessedWithinYear: boolean; conmonStrategy: boolean; reviewsCurrent: boolean; scanned: boolean; scansCurrent: boolean;
  piaRequired: boolean; piaApproved: boolean; cpTestedWithinYear: boolean;
  cat1Open: number; kevOverdue: number; vulnOverdue: number; poamOpen: number; poamLate: number; ownerOrphaned?: number; poamUnownedHigh?: number;
  incidents12mo: number; incidentsOpen: number; incidentReportsOverdue: number; icActive: number; icCurrent: number;
  integ?: IntegFacts;
  /** Incident figures beyond the counts above (incident-core's incidentFacts). */
  inc?: IncidentFacts;
  /** POA&M figures beyond the counts above (poam-org-core's poamFacts). */
  poam?: PoamFacts;
  /** The authorization decision as recorded (ATO, ATO with Conditions, IATT, ...), and the AO's conditions still open and overdue. */
  auth?: { status: string; condOpen: number; condOverdue: number };
  /** Last month's ConMon report to the AO submitted, and acknowledged; evidence requests open past their due date. */
  cm?: { reportedLast: boolean; acknowledgedLast: boolean; evidenceOverdue: number };
  /**
   * Contingency plan approved or reviewed within 12 months (CP-2), a backup restoration test within 12 months (CP-9),
   * the latest contingency test's result ("" when none measured); interconnection agreements expiring soon; and the
   * privacy documentation's review overdue.
   */
  cpx?: { planCurrent: boolean; backupTested: boolean; lastResult: string; icExpiring: number; privacyOverdue: boolean };
  fw?: FwFacts;
  /**
   * Controls in the system's baseline (tailored out ones excluded; inherited ones take the provider's status): implemented
   * (or alternative, or not applicable), assessed Satisfied (or not applicable), Other Than Satisfied, never assessed, and
   * overdue for reassessment.
   */
  ctl?: { total: number; implemented: number; satisfied: number; ots: number; notAssessed: number; overdue: number; dueSoon?: number; implLate?: number; implNoDate?: number; otsUntracked?: number; regressed?: number; evidenceGaps?: number };
  /** The control baseline: its family ("nist", "dhs", "none", …), controls it selects that aren't on the system, and, on a CMS ARS or DHS 4300A baseline (module on), controls assessed less often than it requires. */
  bl?: { family: string; missing: number; agency: boolean; agencyShort: number };
  crypto?: CryptoFacts;
  dir?: DirectiveFacts;
  /** IA and IA-enabled products listed, those meeting SA-4(7), those NIAP-evaluated, and whether evaluation is required (NSS or DoD). */
  ia?: { total: number; ok: number; evaluated: number; required: boolean };
  /**
   * A.U.D.I.T. account evidence, from the newest snapshot of each A.U.D.I.T. organization linked to the system: active users
   * and those compliant (all, and privileged), required items overdue or missing for active users, and the oldest snapshot's age.
   */
  acct?: { active: number; compliant: number; privActive: number; privCompliant: number; overdue: number; missing: number; oldestDays: number } | undefined;
  /** PKI certificates in use, expired, and expiring within 60 days. */
  certs?: { inUse: number; expired: number; expiring: number };
  /** Classified systems only: facilities in use and whether any has a problem; role holders and those not cleared. */
  classified?: { facilities: number; facilityProblems: number; holders: number; notCleared: number } | undefined;
};

/**
 * Per-system figures for security directives (SI-5): responses to open directives (done, overdue or not acknowledged,
 * reported not met) and, over every directive, responses done and how many by their due date.
 */
export type DirectiveFacts = { open: number; done: number; late: number; notMet: number; finished: number; onTime: number };

/** Per-system figures from the cryptographic inventory, over uses in service. */
export type CryptoFacts = { uses: number; validated: number; cui: number; cuiNotValidated: number; lapsed: number; vulnerable: number; vulnerablePlanned: number };

/** Per-system figures for the frameworks it must meet besides its RMF baseline (SP 800-171, CMMC). */
export type FwFacts = {
  required: number; met: number; conditional: number; cmmc: boolean; affirmDue: number; planNeeded: boolean; planCurrent: boolean; scopeGaps: number;
  /** Requirements MET or N/A, and requirements in all, in the latest assessment of each required framework that has one. */
  reqMet?: number; reqTotal?: number;
  /** Scores (out of 110, the DoD Assessment Methodology as SPRS takes it) of the latest SP 800-171 Rev. 2 or CMMC Level 2 assessment of each required framework. */
  scores110?: number[];
};

/** Per-system figures from the integration layer (security tool findings) and inventory reconciliation. */
export type IntegFacts = {
  connected: boolean; open: number; catIOpen: number; overdue: number; kevOverdue: number;
  closedCount: number; closedDays: number; catIClosedCount: number; catIClosedDays: number;
  hardware: number; vulnCovered: number; agentCovered: number; unmanaged: number; connectorsFailing: number;
};

type FindingFact = { type: string; severity: string | null; status: string; kev: number | boolean; due_date: string | null; first_seen: string; verified_at: string | null };
const day = (t: string) => Date.parse(t.slice(0, 10));

/**
 * Remediation figures from integration findings. Only vulnerabilities and configuration findings count; alerts and
 * incidents are measured under incident handling. Open means Open status (not pending verification, exception or false
 * positive). Time to remediate runs from first detection to the person's verification, for findings verified in the
 * 12 months before today.
 */
export function integFindingFacts(rows: FindingFact[], today: string) {
  const fs = rows.filter((r) => r.type === "vulnerability" || r.type === "configuration");
  const open = fs.filter((r) => r.status === "Open");
  const catI = (r: FindingFact) => r.severity === "critical" || r.severity === "high";
  const yearAgo = day(today) - 365 * 86_400_000;
  const closed = fs.filter((r) => r.status === "Closed - verified" && r.verified_at && day(r.verified_at) >= yearAgo);
  const days = (r: FindingFact) => Math.max(0, Math.round((day(r.verified_at!) - day(r.first_seen)) / 86_400_000));
  return {
    open: open.length, catIOpen: open.filter(catI).length,
    overdue: open.filter((r) => r.due_date && r.due_date < today).length,
    kevOverdue: open.filter((r) => !!r.kev && r.due_date && r.due_date < today).length,
    closedCount: closed.length, closedDays: closed.reduce((a, r) => a + days(r), 0),
    catIClosedCount: closed.filter(catI).length, catIClosedDays: closed.filter(catI).reduce((a, r) => a + days(r), 0),
  };
}

export type Metric = { key: string; label: string; value: number; of?: number; better?: "up" | "down" };
export type Group = { title: string; metrics: Metric[] };

const count = (xs: SysFacts[], f: (s: SysFacts) => boolean) => xs.filter(f).length;
const sum = (xs: SysFacts[], f: (s: SysFacts) => number) => xs.reduce((a, s) => a + f(s), 0);
export const pct = (m: Metric) => (m.of ? Math.round((m.value / m.of) * 1000) / 10 : null);

/** Required frameworks: met, conditional, affirmations, plans and scoping, over the systems that have any. */
function fwGroup(xs: SysFacts[]): Group {
  const ys = xs.filter((s) => s.fw?.required).map((s) => s.fw!);
  const cmmc = ys.filter((f) => f.cmmc), plans = ys.filter((f) => f.planNeeded);
  return { title: "Required frameworks (SP 800-171, CMMC)", metrics: [
    { key: "fw_systems", label: "Systems with required frameworks", value: ys.length, of: xs.length },
    { key: "fw_met", label: "Required frameworks met", value: ys.reduce((a, f) => a + f.met, 0), of: ys.reduce((a, f) => a + f.required, 0), better: "up" },
    { key: "fw_systems_met", label: "Systems meeting every required framework", value: ys.filter((f) => f.met === f.required).length, of: ys.length, better: "up" },
    { key: "fw_conditional", label: "Conditional CMMC statuses (POA&M closeout pending)", value: ys.reduce((a, f) => a + f.conditional, 0), better: "down" },
    { key: "fw_affirm_due", label: "CMMC affirmations due", value: ys.reduce((a, f) => a + f.affirmDue, 0), better: "down" },
    { key: "fw_plans_current", label: "SP 800-171 system security plans current", value: plans.filter((f) => f.planCurrent).length, of: plans.length, better: "up" },
    { key: "fw_scope_gaps", label: "Systems with CMMC scoping gaps", value: cmmc.filter((f) => f.scopeGaps > 0).length, of: cmmc.length, better: "down" },
    ...(() => {
      const sc = ys.flatMap((f) => f.scores110 ?? []);
      return sc.length ? [
        { key: "fw_score_low", label: "Lowest SP 800-171 assessment score (out of 110)", value: Math.min(...sc), better: "up" as const },
        { key: "fw_score_full", label: "SP 800-171 assessments scoring 110", value: sc.filter((x) => x >= 110).length, of: sc.length, better: "up" as const },
        { key: "fw_score_below_88", label: "SP 800-171 assessments scoring below 88 (too low for Conditional status)", value: sc.filter((x) => x < 88).length, of: sc.length, better: "down" as const },
      ] : [];
    })(),
    ...(ys.some((f) => f.reqTotal) ? [{ key: "fw_req_met", label: "Requirements MET or N/A in the latest assessments", value: ys.reduce((a, f) => a + (f.reqMet ?? 0), 0), of: ys.reduce((a, f) => a + (f.reqTotal ?? 0), 0), better: "up" as const }] : []),
  ] };
}

/** Security controls in the systems' baselines (SP 800-53 or CNSSI 1253), over the systems that have selected controls. */
function controlsGroup(xs: SysFacts[]): Group {
  const ys = xs.filter((s) => s.ctl?.total).map((s) => s.ctl!), total = ys.reduce((a, c) => a + c.total, 0);
  const add = (f: (c: NonNullable<SysFacts["ctl"]>) => number) => ys.reduce((a, c) => a + f(c), 0);
  return { title: "Security controls", metrics: [
    { key: "ctl_systems", label: "Systems with selected controls", value: ys.length, of: xs.length, better: "up" },
    { key: "ctl_total", label: "Controls selected", value: total },
    { key: "ctl_implemented", label: "Controls implemented (or not applicable)", value: add((c) => c.implemented), of: total, better: "up" },
    { key: "ctl_satisfied", label: "Controls assessed Satisfied (or not applicable)", value: add((c) => c.satisfied), of: total, better: "up" },
    { key: "ctl_ots", label: "Controls Other Than Satisfied", value: add((c) => c.ots), of: total, better: "down" },
    { key: "ctl_not_assessed", label: "Controls never assessed", value: add((c) => c.notAssessed), of: total, better: "down" },
    { key: "ctl_overdue", label: "Controls overdue for reassessment", value: add((c) => c.overdue), of: total, better: "down" },
    { key: "ctl_due_soon", label: "Controls due for assessment within 30 days", value: add((c) => c.dueSoon ?? 0), of: total },
    { key: "ctl_satisfied_no_evidence", label: "Controls assessed Satisfied without current evidence", value: add((c) => c.evidenceGaps ?? 0), of: add((c) => c.satisfied), better: "down" },
    { key: "ctl_ots_untracked", label: "Controls Other Than Satisfied with no open POA&M item", value: add((c) => c.otsUntracked ?? 0), of: add((c) => c.ots), better: "down" },
    { key: "ctl_regressed", label: "Controls Satisfied before, now Other Than Satisfied", value: add((c) => c.regressed ?? 0), of: add((c) => c.ots), better: "down" },
    { key: "ctl_impl_late", label: "Controls past their planned implementation date", value: add((c) => c.implLate ?? 0), of: add((c) => c.total - c.implemented), better: "down" },
    { key: "ctl_impl_no_date", label: "Controls not yet implemented with no planned date", value: add((c) => c.implNoDate ?? 0), of: add((c) => c.total - c.implemented), better: "down" },
    { key: "ctl_systems_implemented", label: "Systems with every control implemented", value: ys.filter((c) => c.implemented === c.total).length, of: ys.length, better: "up" },
  ] };
}

/** Control baselines: which systems have one, which lack controls it selects, the families in use, and agency assessment frequencies. */
export const BASELINE_FAMILY_NAMES: Record<string, string> = { nist: "NIST SP 800-53B", rev4: "NIST SP 800-53 Rev. 4", cnssi: "CNSSI 1253", fedramp: "FedRAMP", dhs: "DHS 4300A", cms: "CMS ARS" };
function baselinesGroup(xs: SysFacts[]): Group {
  const ys = xs.filter((s) => s.bl).map((s) => s.bl!), withBl = ys.filter((b) => b.family !== "none"), agency = ys.filter((b) => b.agency);
  return { title: "Control baselines", metrics: [
    { key: "bl_systems", label: "Systems with a control baseline", value: withBl.length, of: ys.length, better: "up" },
    { key: "bl_missing_systems", label: "Systems missing controls their baseline selects", value: withBl.filter((b) => b.missing).length, of: withBl.length, better: "down" },
    { key: "bl_missing", label: "Controls a baseline selects that aren't on the system", value: withBl.reduce((a, b) => a + b.missing, 0), better: "down" },
    ...Object.entries(BASELINE_FAMILY_NAMES).filter(([f]) => withBl.some((b) => b.family === f))
      .map(([f, name]) => ({ key: `bl_family_${f}`, label: `Systems on ${name}`, value: withBl.filter((b) => b.family === f).length, of: withBl.length })),
    ...(agency.length ? [
      { key: "bl_agency_short_systems", label: "Systems on DHS 4300A or CMS ARS with controls assessed less often than required", value: agency.filter((b) => b.agencyShort).length, of: agency.length, better: "down" as const },
      { key: "bl_agency_short", label: "Controls assessed less often than DHS 4300A or CMS ARS requires", value: agency.reduce((a, b) => a + b.agencyShort, 0), better: "down" as const },
    ] : []),
  ] };
}

/** Cryptography: FIPS validation and post-quantum readiness, over the systems with a cryptographic inventory. */
function cryptoGroup(xs: SysFacts[]): Group {
  const ys = xs.filter((s) => s.crypto?.uses).map((s) => s.crypto!);
  const t = (k: keyof CryptoFacts) => ys.reduce((a, f) => a + f[k], 0);
  return { title: "Cryptography (SC-13, post-quantum readiness)", metrics: [
    { key: "crypto_systems", label: "Systems with a cryptographic inventory", value: ys.length, of: xs.length, better: "up" },
    { key: "crypto_validated", label: "Uses in service with FIPS-validated or NSA-approved cryptography", value: t("validated"), of: t("uses"), better: "up" },
    { key: "crypto_cui_unvalidated", label: "Uses protecting CUI without FIPS-validated cryptography", value: t("cuiNotValidated"), of: t("cui"), better: "down" },
    { key: "crypto_lapsed", label: "Validated modules historical, revoked or past sunset", value: t("lapsed"), better: "down" },
    { key: "crypto_vulnerable", label: "Uses relying on quantum-vulnerable public-key algorithms", value: t("vulnerable"), of: t("uses"), better: "down" },
    { key: "crypto_pq_planned", label: "Quantum-vulnerable uses with a migration plan", value: t("vulnerablePlanned"), of: t("vulnerable"), better: "up" },
  ] };
}

/** Security directives: carried out on time, or the gap reported (SI-5). */
function directiveGroup(xs: SysFacts[]): Group {
  const ys = xs.map((s) => s.dir).filter((d): d is DirectiveFacts => !!d);
  const t = (k: keyof DirectiveFacts) => ys.reduce((a, f) => a + f[k], 0);
  return { title: "Security directives (SI-5)", metrics: [
    { key: "dir_systems", label: "Systems with an open directive", value: ys.filter((d) => d.open).length, of: xs.length },
    { key: "dir_done", label: "Responses to open directives done (compliant, mitigated or not applicable)", value: t("done"), of: t("open"), better: "up" },
    { key: "dir_late", label: "Responses overdue or not acknowledged", value: t("late"), of: t("open"), better: "down" },
    { key: "dir_not_met", label: "Responses reported not met", value: t("notMet"), of: t("open"), better: "down" },
    { key: "dir_on_time", label: "Responses done by their due date (all directives)", value: t("onTime"), of: t("finished"), better: "up" },
  ] };
}

/** IA products: NIAP evaluation (SA-4(7)), over the systems that list any. */
function iaGroup(xs: SysFacts[]): Group {
  const ys = xs.map((s) => s.ia).filter((x): x is NonNullable<SysFacts["ia"]> => !!x && x.total > 0);
  const t = (k: "total" | "ok" | "evaluated") => ys.reduce((a, f) => a + f[k], 0);
  const req = ys.filter((y) => y.required);
  return { title: "IA products (SA-4(7))", metrics: [
    { key: "ia_systems", label: "Systems with an IA product list", value: ys.length, of: xs.length, better: "up" },
    { key: "ia_ok", label: "Products meeting SA-4(7)", value: t("ok"), of: t("total"), better: "up" },
    { key: "ia_evaluated", label: "Products NIAP-evaluated", value: t("evaluated"), of: t("total"), better: "up" },
    { key: "ia_required_gaps", label: "Products not meeting SA-4(7) where NIAP evaluation is required", value: req.reduce((a, y) => a + y.total - y.ok, 0), of: req.reduce((a, y) => a + y.total, 0), better: "down" },
  ] };
}

/** PKI certificates (SC-17), over the systems that record any. */
function certGroup(xs: SysFacts[]): Group {
  const ys = xs.map((s) => s.certs).filter((x): x is NonNullable<SysFacts["certs"]> => !!x && x.inUse > 0);
  const t = (k: "inUse" | "expired" | "expiring") => ys.reduce((a, f) => a + f[k], 0);
  return { title: "PKI certificates (SC-17)", metrics: [
    { key: "cert_systems", label: "Systems recording their certificates", value: ys.length, of: xs.length, better: "up" },
    { key: "cert_in_use", label: "Certificates in use", value: t("inUse") },
    { key: "cert_expired", label: "Certificates expired and still in use", value: t("expired"), of: t("inUse"), better: "down" },
    { key: "cert_expiring", label: "Certificates expiring within 60 days", value: t("expiring"), of: t("inUse"), better: "down" },
  ] };
}

/** Classified systems: where they run (PE-3) and who holds roles on them (PS-3, PS-6). Counts only. */
function classifiedGroup(xs: SysFacts[]): Group {
  const ys = xs.map((s) => s.classified).filter((x): x is NonNullable<SysFacts["classified"]> => !!x);
  return { title: "Classified systems: facilities and personnel", metrics: [
    { key: "cls_systems", label: "Classified systems", value: ys.length, of: xs.length },
    { key: "cls_facility_ok", label: "Classified systems with every facility approved at their level", value: ys.filter((y) => y.facilities > 0 && !y.facilityProblems).length, of: ys.length, better: "up" },
    { key: "cls_cleared", label: "Role holders cleared for their classified system", value: ys.reduce((a, y) => a + y.holders - y.notCleared, 0), of: ys.reduce((a, y) => a + y.holders, 0), better: "up" },
  ] };
}

export function metrics(xs: SysFacts[]): Group[] {
  const n = xs.length, hva = xs.filter((s) => s.hva), high = xs.filter((s) => s.impact === "High"), pia = xs.filter((s) => s.piaRequired), scanned = xs.filter((s) => s.scanned);
  return [
    { title: "Inventory", metrics: [
      { key: "systems", label: "Systems", value: n },
      { key: "impact_high", label: "High impact", value: high.length, of: n },
      { key: "impact_moderate", label: "Moderate impact", value: count(xs, (s) => s.impact === "Moderate"), of: n },
      { key: "impact_low", label: "Low impact", value: count(xs, (s) => s.impact === "Low"), of: n },
      { key: "uncategorized", label: "Not yet categorized", value: count(xs, (s) => !s.impact), of: n, better: "down" },
      { key: "hva", label: "High value assets", value: hva.length, of: n },
      { key: "nss", label: "National security systems", value: count(xs, (s) => s.nss), of: n },
      { key: "cloud", label: "Cloud-hosted", value: count(xs, (s) => s.cloud), of: n },
      { key: "fisma", label: "FISMA reportable", value: count(xs, (s) => s.fisma), of: n },
      { key: "agency_operated", label: "Operated by the agency", value: count(xs, (s) => s.operatedBy === "Agency"), of: n },
      { key: "contractor_operated", label: "Operated by a contractor", value: count(xs, (s) => s.operatedBy === "Contractor"), of: n },
    ] },
    { title: "Authorization", metrics: [
      { key: "authorized", label: "Current authorization (ATO, ATO with conditions or IATT)", value: count(xs, (s) => s.authorized), of: n, better: "up" },
      { key: "authorized_high", label: "High-impact systems authorized", value: count(high, (s) => s.authorized), of: high.length, better: "up" },
      { key: "authorized_hva", label: "High value assets authorized", value: count(hva, (s) => s.authorized), of: hva.length, better: "up" },
      { key: "expiring90", label: "Authorizations expiring within 90 days", value: count(xs, (s) => s.authorized && s.atoDays != null && s.atoDays <= 90), of: n, better: "down" },
      { key: "expired", label: "Authorizations expired", value: count(xs, (s) => !s.authorized && !s.notAuthorized && s.atoDays != null && s.atoDays < 0), of: n, better: "down" },
      { key: "not_authorized", label: "Never authorized", value: count(xs, (s) => s.notAuthorized), of: n, better: "down" },
      ...(xs.some((s) => s.auth) ? [
        { key: "expiring180", label: "Authorizations expiring within 180 days", value: count(xs, (s) => s.authorized && s.atoDays != null && s.atoDays <= 180), of: n, better: "down" as const },
        { key: "auth_conditions", label: "Authorized with conditions", value: count(xs, (s) => s.authorized && s.auth?.status === "ATO with Conditions"), of: n },
        { key: "auth_iatt", label: "On an interim authorization to test (IATT)", value: count(xs, (s) => s.authorized && s.auth?.status === "IATT"), of: n },
        { key: "ato_conditions_open", label: "Conditions of authorization still open", value: sum(xs, (s) => s.auth?.condOpen ?? 0), better: "down" as const },
        { key: "ato_conditions_overdue", label: "Conditions of authorization past their due date", value: sum(xs, (s) => s.auth?.condOverdue ?? 0), of: sum(xs, (s) => s.auth?.condOpen ?? 0), better: "down" as const },
      ] : []),
    ] },
    { title: "Assessment and continuous monitoring", metrics: [
      { key: "assessed_year", label: "Assessed within the last 12 months", value: count(xs, (s) => s.assessedWithinYear), of: n, better: "up" },
      { key: "conmon_strategy", label: "ConMon strategy documented", value: count(xs, (s) => s.conmonStrategy), of: n, better: "up" },
      { key: "reviews_current", label: "Recurring reviews current", value: count(xs, (s) => s.reviewsCurrent), of: n, better: "up" },
      { key: "scans_current", label: "Every host scanned within 30 days", value: count(scanned, (s) => s.scansCurrent), of: scanned.length, better: "up" },
      { key: "not_scanned", label: "No vulnerability scans imported", value: n - scanned.length, of: n, better: "down" },
      ...(xs.some((s) => s.cm) ? [
        { key: "conmon_reported", label: "Last month's continuous monitoring report submitted to the AO", value: count(xs, (s) => !!s.cm?.reportedLast), of: n, better: "up" as const },
        { key: "conmon_acknowledged", label: "Last month's report acknowledged by the AO", value: count(xs, (s) => !!s.cm?.acknowledgedLast), of: count(xs, (s) => !!s.cm?.reportedLast), better: "up" as const },
        { key: "evidence_overdue", label: "Evidence requests past their due date", value: sum(xs, (s) => s.cm?.evidenceOverdue ?? 0), better: "down" as const },
      ] : []),
    ] },
    ...(xs.some((s) => s.ctl?.total) ? [controlsGroup(xs)] : []),
    ...(xs.some((s) => s.bl) ? [baselinesGroup(xs)] : []),
    { title: "Privacy, contingency and interconnections", metrics: [
      { key: "pia_approved", label: "PIA approved where required", value: count(pia, (s) => s.piaApproved), of: pia.length, better: "up" },
      { key: "cp_tested", label: "Contingency plan tested within 12 months", value: count(xs, (s) => s.cpTestedWithinYear), of: n, better: "up" },
      { key: "ic_current", label: "Active interconnections with a current agreement", value: sum(xs, (s) => s.icCurrent), of: sum(xs, (s) => s.icActive), better: "up" },
      ...(xs.some((s) => s.cpx) ? [
        { key: "privacy_review_overdue", label: "Approved privacy documentation past its review date", value: count(xs, (s) => !!s.cpx?.privacyOverdue), of: n, better: "down" as const },
        { key: "cp_plan_current", label: "Contingency plan approved or reviewed within 12 months", value: count(xs, (s) => !!s.cpx?.planCurrent), of: n, better: "up" as const },
        { key: "cp_backup_tested", label: "Backup restoration tested within 12 months", value: count(xs, (s) => !!s.cpx?.backupTested), of: n, better: "up" as const },
        { key: "cp_last_met", label: "Latest contingency test met its recovery objectives", value: count(xs, (s) => s.cpx?.lastResult === "Met"), of: count(xs, (s) => !!s.cpx?.lastResult), better: "up" as const },
        { key: "ic_expiring", label: "Interconnection agreements expiring within 90 days", value: sum(xs, (s) => s.cpx?.icExpiring ?? 0), better: "down" as const },
      ] : []),
    ] },
    { title: "Vulnerabilities and POA&M", metrics: [
      { key: "cat1_open", label: "Open CAT I vulnerability instances", value: sum(xs, (s) => s.cat1Open), better: "down" },
      { key: "kev_overdue", label: "Known exploited vulnerabilities past the CISA due date", value: sum(xs, (s) => s.kevOverdue), better: "down" },
      { key: "vuln_overdue_systems", label: "Systems with vulnerabilities past remediation date", value: count(xs, (s) => s.vulnOverdue > 0), of: n, better: "down" },
      { key: "poam_open", label: "Open POA&M items", value: sum(xs, (s) => s.poamOpen), better: "down" },
      { key: "poam_late", label: "Open POA&M items past scheduled completion", value: sum(xs, (s) => s.poamLate), of: sum(xs, (s) => s.poamOpen), better: "down" },
      { key: "poam_unowned_high", label: "Open High or Very High POA&M items with no owner", value: sum(xs, (s) => s.poamUnownedHigh ?? 0), better: "down" },
      { key: "owner_orphaned", label: "POA&M items and controls owned by someone who can no longer own them", value: sum(xs, (s) => s.ownerOrphaned ?? 0), better: "down" },
      ...(xs.some((s) => s.poam) ? (() => { const t = (k: keyof PoamFacts) => sum(xs, (s) => s.poam?.[k] ?? 0); return [
        { key: "poam_high_open", label: "Open POA&M items rated High or Very High", value: t("highOpen"), better: "down" as const },
        { key: "poam_high_late", label: "Open High or Very High POA&M items past scheduled completion", value: t("highLate"), of: t("highOpen"), better: "down" as const },
        { key: "poam_beyond_timeline", label: "Open POA&M items scheduled beyond the remediation timeline", value: t("beyond"), of: sum(xs, (s) => s.poamOpen), better: "down" as const },
        { key: "poam_ms_overdue", label: "Open POA&M items with an overdue milestone", value: t("msOverdue"), of: sum(xs, (s) => s.poamOpen), better: "down" as const },
        { key: "poam_over_year", label: "Open POA&M items more than a year old", value: t("overYear"), better: "down" as const },
        { key: "poam_risk_accepted", label: "POA&M items risk accepted", value: t("accepted") },
        { key: "poam_acceptance_lapsed", label: "POA&M risk acceptances expired or with no expiry date", value: t("acceptLapsed"), of: t("accepted"), better: "down" as const },
        { key: "poam_on_time", label: "POA&M items finished by their scheduled completion (last 12 months)", value: t("finishedOnTime"), of: t("finished"), better: "up" as const },
      ]; })() : []),
    ] },
    ...(xs.some((s) => s.dod) ? [dodGroup(xs)] : []),
    ...(xs.some((s) => s.maint?.records) ? [maintGroup(xs)] : []),
    ...(xs.some((s) => s.integ && (s.integ.connected || s.integ.hardware > 0)) ? [integGroup(xs)] : []),
    ...(xs.some((s) => s.fw?.required) ? [fwGroup(xs)] : []),
    ...(xs.some((s) => s.crypto?.uses) ? [cryptoGroup(xs)] : []),
    ...(xs.some((s) => s.acct) ? [acctGroup(xs)] : []),
    ...(xs.some((s) => s.dir && (s.dir.open || s.dir.finished)) ? [directiveGroup(xs)] : []),
    ...(xs.some((s) => s.ia?.total) ? [iaGroup(xs)] : []),
    ...(xs.some((s) => s.certs?.inUse) ? [certGroup(xs)] : []),
    ...(xs.some((s) => s.classified) ? [classifiedGroup(xs)] : []),
    { title: "Incidents", metrics: [
      { key: "incidents_12mo", label: "Incidents recorded in the last 12 months", value: sum(xs, (s) => s.incidents12mo) },
      { key: "incidents_open", label: "Open incidents", value: sum(xs, (s) => s.incidentsOpen), better: "down" },
      { key: "incident_reports_overdue", label: "Incident reports overdue", value: sum(xs, (s) => s.incidentReportsOverdue), better: "down" },
      ...(xs.some((s) => s.inc) ? (() => { const t = (k: keyof IncidentFacts) => sum(xs, (s) => s.inc?.[k] ?? 0); return [
        { key: "incidents_cat_12mo", label: "Incidents (CAT 1, 2, 4 or 7, not reportable events) in the last 12 months", value: t("incidents") },
        { key: "incidents_pii_12mo", label: "Incidents that may involve PII in the last 12 months", value: t("pii") },
        { key: "incidents_open_cat", label: "Open incidents of CAT 1, 2, 4 or 7", value: t("openIncidents"), better: "down" as const },
        { key: "incidents_open_long", label: `Incidents open more than ${LONG_OPEN_DAYS} days`, value: t("longOpen"), better: "down" as const },
        { key: "incident_reports_on_time", label: "Required incident reports made on time (last 12 months)", value: t("reportsOnTime"), of: t("reportsSettled"), better: "up" as const },
        { key: "incidents_closed_quickly", label: `Incidents closed within ${LONG_OPEN_DAYS} days of detection (closed in the last 12 months)`, value: t("closedQuickly"), of: t("closed"), better: "up" as const },
      ]; })() : []),
    ] },
  ];
}

function integGroup(xs: SysFacts[]): Group {
  const ys = xs.filter((s) => s.integ?.connected).map((s) => s.integ!);
  const t = (f: (i: IntegFacts) => number) => ys.reduce((a, i) => a + f(i), 0);
  // Coverage counts every system with inventoried hardware, connected or not (ACAS scans on the Scans tab count too).
  const all = xs.map((s) => s.integ).filter((i): i is IntegFacts => !!i);
  const a = (f: (i: IntegFacts) => number) => all.reduce((n, i) => n + f(i), 0);
  const withHw = all.filter((i) => i.hardware > 0);
  const closed = t((i) => i.closedCount), catIClosed = t((i) => i.catIClosedCount);
  return { title: "Security tool findings and coverage", metrics: [
    { key: "integ_systems", label: "Systems receiving security tool data", value: ys.length, of: xs.length, better: "up" },
    { key: "integ_open", label: "Open vulnerability and configuration findings", value: t((i) => i.open), better: "down" },
    { key: "integ_cat1_open", label: "Open CAT I findings (critical or high)", value: t((i) => i.catIOpen), better: "down" },
    { key: "integ_overdue", label: "Open findings past their due date", value: t((i) => i.overdue), of: t((i) => i.open), better: "down" },
    { key: "integ_kev_overdue", label: "Known exploited vulnerabilities past due (BOD 22-01)", value: t((i) => i.kevOverdue), better: "down" },
    ...(closed ? [{ key: "integ_mttr", label: `Mean days to remediate, verified in the last 12 months (${closed} finding${closed === 1 ? "" : "s"})`, value: Math.round(t((i) => i.closedDays) / closed), better: "down" as const }] : []),
    ...(catIClosed ? [{ key: "integ_mttr_cat1", label: `Mean days to remediate CAT I (${catIClosed})`, value: Math.round(t((i) => i.catIClosedDays) / catIClosed), better: "down" as const }] : []),
    { key: "integ_vuln_covered", label: "Inventoried hardware scanned for vulnerabilities in 30 days", value: a((i) => i.vulnCovered), of: a((i) => i.hardware), better: "up" },
    { key: "integ_agent_covered", label: "Inventoried hardware with an endpoint agent seen in 30 days", value: a((i) => i.agentCovered), of: a((i) => i.hardware), better: "up" },
    { key: "integ_full_scan", label: "Systems with every inventoried host scanned in 30 days", value: withHw.filter((i) => i.vulnCovered === i.hardware).length, of: withHw.length, better: "up" },
    { key: "integ_unmanaged", label: "Hosts seen by tools but not in the inventory", value: a((i) => i.unmanaged), better: "down" },
    { key: "integ_connectors_failing", label: "Connectors failing", value: t((i) => i.connectorsFailing), better: "down" },
  ] };
}

export type Snapshot = Record<string, { value: number; of?: number }>;
export const snapshotOf = (gs: Group[]): Snapshot => Object.fromEntries(gs.flatMap((g) => g.metrics.map((m) => [m.key, { value: m.value, ...(m.of !== undefined ? { of: m.of } : {}) }])));

/** Change from a snapshot: in percentage points when the metric is a share, otherwise in counts; and whether it improved. */
export function delta(m: Metric, prev: { value: number; of?: number } | undefined) {
  if (!prev) return null;
  const now = m.of !== undefined && m.of > 0 ? (m.value / m.of) * 100 : m.of !== undefined ? null : m.value;
  const was = prev.of !== undefined && prev.of > 0 ? (prev.value / prev.of) * 100 : prev.of !== undefined ? null : prev.value;
  if (now == null || was == null) return null;
  const d = Math.round((now - was) * 10) / 10;
  if (!d) return { d: 0, unit: m.of !== undefined ? "pts" : "", good: null };
  return { d, unit: m.of !== undefined ? "pts" : "", good: m.better ? (m.better === "up" ? d > 0 : d < 0) : null };
}

export function csv(gs: Group[], asOf: string, prev?: Snapshot) {
  const rows: (string | number)[][] = [["Group", "Metric", "Value", "Of", "Percent", "As of", ...(prev ? ["Change since snapshot"] : [])]];
  for (const g of gs) for (const m of g.metrics) {
    const p = pct(m), d = prev ? delta(m, prev[m.key]) : null;
    rows.push([g.title, m.label, m.value, m.of ?? "", p ?? "", asOf, ...(prev ? [d ? (d.d === 0 ? "no change" : `${d.d > 0 ? "up" : "down"} ${Math.abs(d.d)}${d.unit ? ` ${d.unit}` : ""}`) : ""] : [])]);
  }
  return rows;
}

/** DoD systems: CSSP alignment (DoDI 8530.01) and DISN connection approvals. */
function dodGroup(xs: SysFacts[]): Group {
  const dod = xs.filter((s) => s.dod), disn = dod.filter((s) => s.dod!.disn);
  return { title: "DoD", metrics: [
    { key: "dod_systems", label: "DoD systems", value: dod.length, of: xs.length },
    { key: "cssp_current", label: "Aligned to a CSSP under a current agreement (DoDI 8530.01)", value: count(dod, (s) => s.dod!.csspCurrent), of: dod.length, better: "up" },
    { key: "disn_current", label: "On NIPRNet or SIPRNet with a current ATC or IATC", value: count(disn, (s) => s.dod!.disnCurrent), of: disn.length, better: "up" },
  ] };
}

/** Account evidence from A.U.D.I.T. (AC-2, AT-2, AT-3, PS-6): users holding every required item, as A.U.D.I.T. judges them. */
function acctGroup(xs: SysFacts[]): Group {
  const ys = xs.filter((s) => s.acct);
  return { title: "Account evidence (A.U.D.I.T.)", metrics: [
    { key: "acct_systems", label: "Systems with an A.U.D.I.T. snapshot", value: ys.length, of: xs.length, better: "up" },
    { key: "acct_fresh", label: "Systems whose snapshots are all within 30 days", value: ys.filter((s) => s.acct!.oldestDays <= 30).length, of: ys.length, better: "up" },
    { key: "acct_compliant", label: "Active users holding every required item", value: sum(ys, (s) => s.acct!.compliant), of: sum(ys, (s) => s.acct!.active), better: "up" },
    { key: "acct_priv_compliant", label: "Active privileged users holding every required item", value: sum(ys, (s) => s.acct!.privCompliant), of: sum(ys, (s) => s.acct!.privActive), better: "up" },
    { key: "acct_overdue", label: "Required items overdue for active users", value: sum(ys, (s) => s.acct!.overdue), better: "down" },
    { key: "acct_missing", label: "Required items missing for active users", value: sum(ys, (s) => s.acct!.missing), better: "down" },
  ] };
}

/** Maintenance (MA-2, MA-4, MA-5): records needing attention, and remote sessions without multifactor authentication. */
function maintGroup(xs: SysFacts[]): Group {
  const kept = xs.filter((s) => s.maint?.records);
  return { title: "Maintenance", metrics: [
    { key: "maint_systems", label: "Systems keeping a maintenance log", value: kept.length, of: xs.length, better: "up" },
    { key: "maint_attention", label: "Maintenance records needing attention", value: sum(kept, (s) => s.maint!.attention), of: sum(kept, (s) => s.maint!.records), better: "down" },
    { key: "maint_no_mfa", label: "Nonlocal maintenance sessions in the last 90 days without multifactor authentication", value: sum(kept, (s) => s.maint!.noMfa90), better: "down" },
  ] };
}

/** Metrics groups that belong wholly to one module, by title prefix; and single figures in shared groups, by key. */
const GROUP_MODULE: [string, string][] = [["Required frameworks", "frameworks"], ["Cryptography", "crypto"], ["Security directives", "directives"], ["IA products", "inventory"],
  ["PKI certificates", "pki"], ["Maintenance", "inventory"], ["Security tool findings", "integrations"], ["Incidents", "incidents"], ["Account evidence", "audit"]];
const METRIC_MODULE: Record<string, string> = { scans_current: "scans", not_scanned: "scans", cat1_open: "scans", kev_overdue: "scans", vuln_overdue_systems: "scans",
  pia_approved: "privacy", cp_tested: "contingency", cls_facility_ok: "facilities", cls_cleared: "personnel" };
/** The groups and figures of the modules in use; a group left with nothing (or only its count of systems) is dropped. */
export function forModules(gs: Group[], on: Set<string>): Group[] {
  return gs.filter((g) => { const m = GROUP_MODULE.find(([t]) => g.title.startsWith(t)); return !m || on.has(m[1]); })
    .map((g) => ({ ...g, metrics: g.metrics.filter((m) => { const mod = METRIC_MODULE[m.key]; return !mod || on.has(mod); }) }))
    .filter((g) => g.metrics.length > 0 && !(g.title.startsWith("Classified systems") && g.metrics.length === 1));
}
