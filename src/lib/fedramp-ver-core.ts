// FedRAMP Vulnerability Evaluation and Reporting (VER) and the Vulnerability Detection and Response timeframes (VDR-TFR) of the
// Consolidated Rules for 2026, for vulnerability records: the evaluation, deadlines read from the bundled rules for the
// system's class, and the reports as JSON shaped by FedRAMP's draft schemas (vulnerability detail report 0.1.1, accepted
// vulnerability info 0.1.1, historical activity 0.1.1, with the common definitions' vulnerabilityDetail). Pure.

import { isOneOf } from "./guards-core.ts";

type Obj = Record<string, any>;
export type Cls = "A" | "B" | "C" | "D";

/** A rule from the bundled dataset by ID, wherever it sits. */
export function frRule(d: { FRR: Obj }, id: string): Obj | null {
  for (const pr of Object.values(d.FRR) as Obj[]) for (const subs of Object.values(pr.data ?? {}) as Obj[]) for (const rs of Object.values(subs) as Obj[]) if (rs[id]) return rs[id];
  return null;
}
const days = (t: Obj | undefined) => (t && t.timeframe_type === "days" && Number.isFinite(t.timeframe_num) ? Number(t.timeframe_num) : null);

/** Days from detection to evaluation for the class (VER-TFR-EVU). */
export const evaluationDays = (d: { FRR: Obj }, cls: Cls) => days(frRule(d, "VER-TFR-EVU")?.varies_by_class?.[cls.toLowerCase()]);
/** Days from evaluation after which a vulnerability not fully mitigated or remediated must be accepted (VER-TFR-MAV). */
export const acceptDays = (d: { FRR: Obj }) => days(frRule(d, "VER-TFR-MAV") ?? undefined);
/**
 * Days from evaluation to partially mitigate, fully mitigate or remediate to a lower rating (VDR-TFR-PVR), by the class,
 * the current rating and internet reachability and likely exploitability. Null when the table sets none (N0 and N1).
 */
export function mitigationDays(d: { FRR: Obj }, cls: Cls, pain: number, irv: boolean, lev: boolean) {
  const t = frRule(d, "VDR-TFR-PVR")?.varies_by_class?.[cls.toLowerCase()]?.pain_timeframes?.[String(pain)];
  return days(t?.[!lev ? "nlev" : irv ? "irv_lev" : "nirv_lev"]);
}

export const DISPOSITIONS = ["Fully Mitigated", "Partially Mitigated", "Remediated", "False Positive"] as const;
export type Vuln = {
  id: number; title: string; detected_at: string; detection_source: string; evaluated_at: string | null;
  irv: number | null; lev: number | null; pain: number | null; reductions: { at: string; rating: number }[];
  next_at: string | null; next_rating: number | null; accepted: number; acceptance: string; disposition: string; disposed_at: string | null;
  impact: string; supplementary: string; kev_due: string | null;
};

const addDays = (iso: string, n: number) => new Date(Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : toIso(iso)) + n * 86400_000).toISOString();
export function toIso(v: string) { return /Z$|[+-]\d\d:\d\d$/.test(v) ? new Date(v).toISOString() : new Date(`${v.replace(" ", "T")}${v.length === 10 ? "T00:00:00" : ""}Z`).toISOString(); }

export type VulnStatus = { evaluationDue: string | null; mitigationDue: string | null; acceptBy: string | null; overdue: boolean; why: string[]; mustAccept: boolean };

/**
 * Where a record stands against the timeframes for the class: evaluation (from detection), mitigation (from evaluation, or
 * from the last reduction, since the rules count from evaluation without saying how a reduction restarts the clock), the
 * point at which it must be accepted, and the KEV due date (VDR-TFR-KEV). Closed or accepted records aren't overdue.
 */
export function vulnStatus(v: Vuln, d: { FRR: Obj }, cls: Cls, now: string): VulnStatus {
  const why: string[] = [];
  const open = !v.disposition;
  const ev = evaluationDays(d, cls);
  const evaluationDue = ev != null ? addDays(v.detected_at, ev) : null;
  if (open && !v.evaluated_at && evaluationDue && now > evaluationDue) why.push(`Not evaluated within ${ev} days of detection (VER-TFR-EVU).`);
  let mitigationDue: string | null = null, acceptBy: string | null = null;
  if (v.evaluated_at && v.pain != null && v.irv != null && v.lev != null) {
    const md = mitigationDays(d, cls, v.pain, !!v.irv, !!v.lev);
    const from = v.reductions.length ? v.reductions[v.reductions.length - 1].at : v.evaluated_at;
    if (md != null) mitigationDue = addDays(from, md);
    if (open && !v.accepted && mitigationDue && now > mitigationDue) why.push(`Not reduced from N${v.pain} within ${md} days (VDR-TFR-PVR).`);
    const ad = acceptDays(d);
    if (ad != null) acceptBy = addDays(v.evaluated_at, ad);
  }
  if (open && v.kev_due && now.slice(0, 10) > v.kev_due) why.push(`Past the CISA KEV due date ${v.kev_due} (VDR-TFR-KEV).`);
  const mustAccept = open && !v.accepted && !!acceptBy && now > acceptBy;
  if (mustAccept) why.push("Not fully mitigated or remediated within 192 days of evaluation: categorize it as accepted (VER-TFR-MAV).");
  return { evaluationDue, mitigationDue, acceptBy, overdue: open && !v.accepted && why.length > 0, why, mustAccept };
}

export function vulnProblem(v: Pick<Vuln, "title" | "detected_at" | "evaluated_at" | "irv" | "lev" | "pain" | "accepted" | "acceptance" | "disposition" | "next_at" | "next_rating">) {
  if (!v.title.trim()) return "Describe the vulnerability.";
  if (v.pain != null && !(Number.isInteger(v.pain) && v.pain >= 0 && v.pain <= 5)) return "A Potential Agency Impact N-rating is N0 to N5 (VER-EVA-EPA).";
  if (v.evaluated_at && (v.irv == null || v.lev == null || v.pain == null)) return "An evaluation records internet reachability, likely exploitability and the N-rating (VER-EVA-EIR, -ELX, -EPA).";
  if (v.evaluated_at && v.evaluated_at < v.detected_at) return "The evaluation is before the detection.";
  if (v.accepted && !v.acceptance.trim()) return "Explain why this is an accepted vulnerability (VER-RPT-AVI).";
  if (v.disposition && !isOneOf(DISPOSITIONS, v.disposition)) return "Unknown final disposition.";
  if ((v.next_at == null) !== (v.next_rating == null)) return "A projected next reduction needs both its date and target rating.";
  if (v.next_rating != null && v.pain != null && v.next_rating >= v.pain) return "The next reduction's target rating must be lower than the current one.";
  return null;
}

/** A recorded reduction appends to the history; a lower rating is the only kind a reduction can be. */
export function reduce(v: Vuln, rating: number, at: string): Vuln {
  if (v.pain == null || rating >= v.pain) throw new Error("A reduction lowers the N-rating.");
  return { ...v, pain: rating, reductions: [...v.reductions, { at, rating }], next_at: null, next_rating: null };
}

/** One record as the common definitions' vulnerabilityDetail. Kept short on purpose (VER-RPT-NID). */
export function vulnDetail(v: Vuln, st: VulnStatus) {
  return {
    providerTrackingId: `VULN-${v.id}`,
    detection: { detectedAt: toIso(v.detected_at), detectionSource: v.detection_source || "Not recorded" },
    vulnerabilityDescription: v.title.trim(),
    ...(v.impact.trim() ? { potentialAgencyImpact: v.impact.trim() } : {}),
    ...(v.evaluated_at ? { evaluationCompletedAt: toIso(v.evaluated_at) } : {}),
    ...(v.irv != null ? { isInternetReachable: !!v.irv } : {}),
    ...(v.lev != null ? { isLikelyExploitable: !!v.lev } : {}),
    ...(v.pain != null ? { currentRating: v.pain } : {}),
    ...(v.next_at && v.next_rating != null ? { projectedNextReduction: { estimatedAt: toIso(v.next_at), targetRating: v.next_rating } } : {}),
    overdueStatus: st.overdue ? { isOverdue: true, explanation: st.why.join(" ") } : { isOverdue: false },
    ...(v.supplementary.trim() ? { supplementaryRiskInformation: v.supplementary.trim() } : {}),
    ...(v.reductions.length ? { painReductionEvents: v.reductions.map((r) => ({ reducedAt: toIso(r.at), rating: r.rating })) } : {}),
    ...(v.disposition ? { finalDisposition: v.disposition } : {}),
  };
}

/** Activity in a period: detected, evaluated, reduced or closed in it, or open through it (VER-RPT-PER covers all activity). */
export function activeIn(v: Vuln, from: string, to: string) {
  const inP = (t: string | null) => !!t && toIso(t) >= from && toIso(t) <= to;
  if (inP(v.detected_at) || inP(v.evaluated_at) || inP(v.disposed_at) || v.reductions.some((r) => inP(r.at))) return true;
  return toIso(v.detected_at) < from && (!v.disposed_at || toIso(v.disposed_at) >= from);
}

export function vdtReport(vs: { v: Vuln; st: VulnStatus }[], from: string, to: string, cpoUri: string) {
  return { certificationPackageOverviewUri: cpoUri, reportPeriod: { from, to }, vulnerabilities: vs.filter(({ v }) => !v.accepted && activeIn(v, from, to)).map(({ v, st }) => vulnDetail(v, st)) };
}
export function aviReport(vs: { v: Vuln; st: VulnStatus }[], from: string, to: string, cpoUri: string) {
  return { certificationPackageOverviewUri: cpoUri, reportPeriod: { from, to },
    acceptedVulnerabilities: vs.filter(({ v }) => !!v.accepted && activeIn(v, from, to)).map(({ v, st }) => ({ vulnerabilityDetail: vulnDetail(v, st), acceptanceRationale: v.acceptance.trim() })) };
}
/** The current snapshot of all records (VER-TFR-MRH): every non-accepted one, closed ones included, and every accepted one. */
export function historyReport(vs: { v: Vuln; st: VulnStatus }[], generatedAt: string, cpoUri: string) {
  return { certificationPackageOverviewUri: cpoUri, generatedAt,
    activeVulnerabilities: vs.filter(({ v }) => !v.accepted).map(({ v, st }) => vulnDetail(v, st)),
    acceptedVulnerabilities: vs.filter(({ v }) => !!v.accepted).map(({ v, st }) => ({ vulnerabilityDetail: vulnDetail(v, st), acceptanceRationale: v.acceptance.trim() })) };
}

/** A POA&M severity for a record's N-rating, for items raised from it (N5 Very High down to N0 and N1 Very Low). */
export const painSeverity = (pain: number | null) => (pain == null ? "Moderate" : (["Very Low", "Very Low", "Low", "Moderate", "High", "Very High"] as const)[pain]);

/**
 * Where a record and its POA&M item disagree on acceptance or closure. Nothing is changed automatically: accepting risk on a
 * POA&M item is the AO's decision, and the FedRAMP categorization is the provider's.
 */
export function poamMismatch(v: Pick<Vuln, "accepted" | "disposition">, poamStatus: string): string | null {
  const poamAccepted = poamStatus === "Risk Accepted", poamClosed = poamStatus === "Completed" || poamStatus === "Closed";
  if (v.accepted && !v.disposition && !poamAccepted && !poamClosed) return "The record is an accepted vulnerability, but its POA&M item isn't Risk Accepted.";
  if (!v.accepted && !v.disposition && poamAccepted) return "The POA&M item is Risk Accepted, but the record isn't categorized as an accepted vulnerability (VER-RPT-AVI).";
  if (v.disposition && v.disposition !== "Partially Mitigated" && !poamClosed) return `The record is closed (${v.disposition}), but its POA&M item is still ${poamStatus}.`;
  if (!v.disposition && poamClosed) return "The POA&M item is closed, but the record has no final disposition.";
  return null;
}
