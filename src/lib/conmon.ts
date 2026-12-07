import "server-only";
import { assessProgressPicture } from "./assess-progress";
import { ctlEvidenceGapCount } from "./ctl-evidence";
import { ownerPicture } from "./ownership";
import { ownerGapCount } from "./ownership-core";
import { msPicture } from "./poam-ms";
import { findingCounts } from "./findings";
import { inheritPicture } from "./inherit";
import { poamAcceptPicture } from "./poam-accept";
import { all, get, run, tx } from "./db";
import { audit, hasRole, type User } from "./auth";
import { postureStats } from "./systems";
import { scanSummary } from "./scan";
import { reviewSummary } from "./reviews";
import { daysUntil } from "./rmf";
import { incidentPicture } from "./incidents";
import { pentestPicture } from "./pentest";
import { gaps as contingencyGaps } from "./contingency";
import { scrmPicture, sboms } from "./scrm";
import { riskPicture } from "./risks";
import { changePicture } from "./changes";
import { evidencePicture } from "./evidence";
import { registration } from "./registration";
import { csspStatus, connectionStatus } from "./registration-core";
import { schedulePicture } from "./schedule";
import { artifactPicture } from "./artifacts";
import { integFacts } from "./metrics";
import { monthBounds, monthOf, type Activity, type Posture } from "./conmon-core";

import { cryptoItems, cryptoPosture } from "./crypto";
import { systemDirectives } from "./directives";
import { iaPicture } from "./niap";
import { maintenancePicture } from "./maintenance";
import { certPicture } from "./certs";
import { facilityPicture, facilityReminders } from "./facility";
import { systemPersonnel, disabledRoleHolders } from "./personnel";
import { conditionsFor } from "./ato-conditions";
import { conditionSummary } from "./ato-conditions-core";
import { interconnectPicture } from "./interconnect";
import { stigSummary } from "./stig";
import { ppsmPicture } from "./ppsm";
import { privacyPicture } from "./privacy";
import { enabledModules } from "./modules";
/** Security tool measures, only for systems with tool data or inventoried hardware (so other systems show nothing new). */
function toolPosture(systemId: number): Partial<Posture> {
  const f = integFacts(systemId);
  const out: Partial<Posture> = {};
  if (f.connected) {
    out.toolCat1Open = f.catIOpen; out.toolOverdue = f.overdue; out.toolKevOverdue = f.kevOverdue; out.connectorsFailing = f.connectorsFailing;
    out.alertsUntriaged = get<{ n: number }>(`SELECT COUNT(*) AS n FROM integ_findings WHERE system_id = ? AND type IN ('alert','incident') AND status = 'Open'
      AND severity IN ('critical','high') AND incident_id IS NULL AND julianday('now') - julianday(created_at) >= 1`, systemId)!.n;
  }
  if (f.connected || f.hardware) out.unmanagedHosts = f.unmanaged;
  if (f.hardware) out.hwNoVulnScan = f.hardware - f.vulnCovered;
  // Only where agents report at all: a system without an endpoint tool connected would otherwise list every host.
  if (f.hardware && f.agentCovered) out.hwNoAgent = f.hardware - f.agentCovered;
  return out;
}
export * from "./conmon-core";

export const REPORT_ROLES = ["ISSM", "ISSO"] as const;
export const ACK_ROLES = ["AO", "AODR"] as const;

/** The system's security posture now (CA-7). */
export function posture(systemId: number): Posture {
  const s = get<{ ato_status: string; ato_expiration: string | null }>("SELECT ato_status, ato_expiration FROM systems WHERE id = ?", systemId)!;
  const st = postureStats(systemId), sc = scanSummary(systemId), rv = reviewSummary(systemId), ip = incidentPicture(systemId), sc2 = scrmPicture(systemId), rk = riskPicture(systemId), ch = changePicture(systemId), evp = evidencePicture(systemId), rgp = (() => { const reg = registration(systemId), d = new Date().toISOString().slice(0, 10); return { reg, cssp: csspStatus(reg, d), conn: connectionStatus(reg, d) }; })(), cs = rgp.cssp, cn = rgp.conn, sch = schedulePicture(systemId);
  const over180 = get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ? AND status IN ('Open','Ongoing') AND julianday('now') - julianday(created_at) > 180", systemId)!.n;
  return {
    atoStatus: s.ato_status, atoDays: daysUntil(s.ato_expiration),
    controls: st.total, assessPct: st.assessPct, overdueAssessments: st.overdueAssessments,
    poamOpen: st.poamOpen, poamHigh: st.poamHigh, poamLate: st.poamLate, poamOver180: over180,
    cat1: sc.cat1, cat2: sc.cat2, cat3: sc.cat3, vulnOverdue: sc.overdue,
    scanHosts: sc.hosts, credentialedPct: sc.hosts ? Math.round((sc.credentialed / sc.hosts) * 100) : 0, staleHosts: sc.stale,
    reviewsOverdue: rv.overdue,
    openIncidents: ip.open, incidentReportsOverdue: ip.overdueReports, contingencyGaps: contingencyGaps(systemId).length, prohibitedSources: sc2.prohibited.length, sbomSevereOpen: sc2.openSevereUntracked, risksHigh: rk.high, riskAcceptancesExpired: rk.acceptanceExpired, riskReviewsOverdue: rk.reviewOverdue, changesReauth: ch.reauthPending, changesEmergencyOverdue: ch.emergencyOverdue, controlsChanged: ch.reassessQueued, evidenceOverdue: evp.overdue, csspExpired: cs.status === "Expired" ? 1 : 0, csspExpiring: cs.status === "Expiring" ? 1 : 0,
    implLate: st.implLate, implNoDate: st.implNoDate, inheritProblems: inheritPicture(systemId).problems.length,
    ...(() => { const f = findingCounts(systemId); return { otsUntracked: f.untracked, regressions: f.regressed }; })(),
    ...(() => { const pa = poamAcceptPicture(systemId); return { poamAcceptExpired: pa.expired.length, poamAcceptNoExpiry: pa.noExpiry.length, poamBeyondTimeline: pa.beyond.length, poamMsOverdue: msPicture(systemId).overdue.length, ownerGaps: ownerGapCount(ownerPicture(systemId)), evidenceGaps: ctlEvidenceGapCount(systemId), assessLate: assessProgressPicture(systemId).length }; })(),
    connectionExpired: cn.status === "Expired" ? 1 : 0, connectionExpiring: cn.status === "Expiring" ? 1 : 0, kevOpen: sc.kev, kevOverdue: sc.kevOverdue, artifactsOverdue: artifactPicture(systemId).overdue, milestonesLate: [...sch.states.values()].filter((x) => x.state === "Late").length,
    ...toolPosture(systemId),
    ...(() => { const c = cryptoPosture(cryptoItems(systemId), new Date().toISOString().slice(0, 10)); return { cryptoCui: c.cui, cryptoRevoked: c.revoked, cryptoLapsed: c.lapsed, cryptoPqOverdue: c.pqOverdue }; })(),
    ...(() => { const before = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10); return { sbomStale: sboms(systemId).filter((d) => (d.created || d.imported_at).slice(0, 10) < before).length }; })(),
    ...(() => {
      const m = maintenancePicture(systemId), since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
      return { maintAttention: m.summary.attention, maintNoMfa: m.list.filter((r) => r.mode === "Nonlocal (remote)" && !r.mfa && r.performed_on >= since).length };
    })(),
    ...(() => {
      const c = certPicture(systemId).summary, fp = facilityPicture(systemId), day = new Date().toISOString().slice(0, 10);
      const reviews = facilityReminders({ id: systemId, name: "" }, fp.rows.map((r) => r.f), day).filter((r) => r.urgency === "Due soon").length;
      return { certExpired: c.expired, certExpiring: c.expiring, facilityProblems: fp.problems.length, facilityReviewsDue: reviews,
        notCleared: systemPersonnel(systemId).bad, disabledRoles: disabledRoleHolders(systemId).length };
    })(),
    ...(() => { const ia = iaPicture(systemId, undefined, rgp.reg); return { iaNotMet: ia.summary.attention, iaRequired: ia.required ? 1 : 0 }; })(),
    ...authorizationPosture(systemId),
    ...(() => { const xs = systemDirectives(systemId).filter((x) => x.d.status !== "Closed"); return { directivesOverdue: xs.filter((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged").length, directivesNotMet: xs.filter((x) => x.k.state === "Not met").length }; })(),
  };
}

/** Conditions of the authorization, interconnection agreements, and the STIG, PPSM, privacy and penetration test measures for the modules that are on. */
export function authorizationPosture(systemId: number, on: Set<string> = enabledModules()): Partial<Posture> {
  const day = new Date().toISOString().slice(0, 10), c = conditionSummary(conditionsFor(systemId), day), ic = interconnectPicture(systemId).summary;
  const out: Partial<Posture> = { conditionsOverdue: c.overdue, conditionsSoon: c.soon, icNoAgreement: ic.noAgreement + ic.expired, icRenewal: ic.expiring + ic.review };
  if (on.has("stigs")) { const s = stigSummary(systemId); Object.assign(out, { stigCat1: s.cat1, stigNotReviewed: s.notReviewed }); }
  if (on.has("ppsm")) { const s = ppsmPicture(systemId).summary; Object.assign(out, { ppsmUndeclared: s.undeclared, ppsmRed: s.red }); }
  if (on.has("privacy")) {
    // Only a system whose PTA says a PIA is required counts: no PTA, or one finding no PII, is the privacy page's to raise.
    const p = privacyPicture(systemId), required = p.det.required === true;
    Object.assign(out, { privacyNotApproved: required && p.summary.status !== "Approved" ? 1 : 0, privacyReviewOverdue: required && p.summary.status === "Approved" && p.summary.review === "Overdue" ? 1 : 0 });
  }
  if (on.has("pentest")) { const s = pentestPicture(systemId, day); Object.assign(out, { pentestOverdue: s.state === "Overdue" || s.state === "Never tested" ? 1 : 0, pentestUntracked: s.untracked }); }
  return out;
}

/** What happened during the month, from the dated records. */
export function activity(systemId: number, month: string, on: Set<string> = enabledModules()): Activity {
  const { start, end } = monthBounds(month);
  const n = (sql: string, ...p: (string | number)[]) => get<{ n: number }>(sql, ...p)?.n ?? 0;
  return {
    scans: n("SELECT COUNT(*) AS n FROM scan_imports WHERE system_id = ? AND imported_at >= ? AND imported_at < ?", systemId, start, end),
    scannedHosts: n("SELECT COALESCE(SUM(hosts), 0) AS n FROM scan_imports WHERE system_id = ? AND imported_at >= ? AND imported_at < ?", systemId, start, end),
    poamOpened: n("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ? AND created_at >= ? AND created_at < ?", systemId, start, end),
    poamOpenedHigh: n("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ? AND created_at >= ? AND created_at < ? AND severity IN ('High','Very High')", systemId, start, end),
    poamClosed: n("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ? AND completed_at >= ? AND completed_at < ? AND status IN ('Completed','Closed')", systemId, start, end),
    milestonesDone: n("SELECT COUNT(*) AS n FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ? AND m.completed_at >= ? AND m.completed_at < ?", systemId, start, end),
    milestonesMissed: n("SELECT COUNT(*) AS n FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ? AND m.due_date >= ? AND m.due_date < ? AND (m.completed_at IS NULL OR m.completed_at >= ?)", systemId, start, end, end),
    controlsAssessed: n("SELECT COUNT(*) AS n FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id WHERE a.system_id = ? AND r.objective_id = '' AND r.assessed_at >= ? AND r.assessed_at < ?", systemId, start, end),
    controlsOts: n("SELECT COUNT(*) AS n FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id WHERE a.system_id = ? AND r.objective_id = '' AND r.result = 'Other Than Satisfied' AND r.assessed_at >= ? AND r.assessed_at < ?", systemId, start, end),
    reviewsDone: n("SELECT COUNT(*) AS n FROM review_events e JOIN recurring_reviews r ON r.id = e.review_id WHERE r.system_id = ? AND e.done_on >= ? AND e.done_on < ? AND e.outcome <> 'Not completed'", systemId, start, end),
    changes: n("SELECT COUNT(*) AS n FROM change_requests WHERE system_id = ? AND created_at >= ? AND created_at < ?", systemId, start, end),
    changesReauth: n("SELECT COUNT(*) AS n FROM change_requests WHERE system_id = ? AND created_at >= ? AND created_at < ? AND reauth_required = 1", systemId, start, end),
    incidentsDetected: n("SELECT COUNT(*) AS n FROM incidents WHERE system_id = ? AND detected_at >= ? AND detected_at < ?", systemId, start, end),
    incidentsClosed: n("SELECT COUNT(*) AS n FROM incidents WHERE system_id = ? AND closed_at >= ? AND closed_at < ?", systemId, start, end),
    ...(get("SELECT 1 AS x FROM integ_connectors WHERE system_id = ? UNION SELECT 1 FROM integ_findings WHERE system_id = ?", systemId, systemId) ? {
      toolFindingsNew: n("SELECT COUNT(*) AS n FROM integ_findings WHERE system_id = ? AND type IN ('vulnerability','configuration') AND status <> 'Not a finding' AND created_at >= ? AND created_at < ?", systemId, start, end),
      toolFindingsVerified: n("SELECT COUNT(*) AS n FROM integ_findings WHERE system_id = ? AND verified_at >= ? AND verified_at < ?", systemId, start, end),
      alertsEscalated: n("SELECT COUNT(*) AS n FROM integ_findings f JOIN incidents i ON i.id = f.incident_id WHERE f.system_id = ? AND i.created_at >= ? AND i.created_at < ?", systemId, start, end),
      connectorRunsFailed: n("SELECT COUNT(*) AS n FROM integ_runs r JOIN integ_connectors c ON c.id = r.connector_id WHERE c.system_id = ? AND r.status = 'failed' AND r.kind IN ('import','sync') AND r.started_at >= ? AND r.started_at < ?", systemId, start, end),
    } : {}),
    conditionsMet: n("SELECT COUNT(*) AS n FROM ato_conditions WHERE system_id = ? AND status = 'Met' AND closed_on >= ? AND closed_on < ?", systemId, start, end),
    agreementsSigned: n("SELECT COUNT(*) AS n FROM interconnections WHERE system_id = ? AND signed_date >= ? AND signed_date < ?", systemId, start, end),
    agreementsReviewed: n("SELECT COUNT(*) AS n FROM interconnections WHERE system_id = ? AND last_review >= ? AND last_review < ?", systemId, start, end),
    ...(on.has("stigs") ? { stigImports: n("SELECT COUNT(*) AS n FROM stig_checklists WHERE system_id = ? AND imported_at >= ? AND imported_at < ?", systemId, start, end) } : {}),
    ...(on.has("pentest") ? { pentestReports: n("SELECT COUNT(*) AS n FROM pentests WHERE system_id = ? AND status IN ('Reported','Closed') AND report_on >= ? AND report_on < ?", systemId, start, end) } : {}),
    ...(on.has("incidents") ? { irExercises: n("SELECT COUNT(*) AS n FROM ir_exercises WHERE system_id = ? AND exercise_date >= ? AND exercise_date < ?", systemId, start, end) } : {}),
    ...(on.has("privacy") ? { piaApproved: n("SELECT COUNT(*) AS n FROM privacy_assessments WHERE system_id = ? AND status = 'Approved' AND approved_at >= ? AND approved_at < ?", systemId, start, end) } : {}),
  };
}

/* ---------- monthly snapshots: the posture as it stood at the end of each month ---------- */

export function recordSnapshot(systemId: number, now = new Date()) {
  run("INSERT INTO conmon_snapshots(system_id, month, posture, taken_at) VALUES (?,?,?,?) ON CONFLICT(system_id, month) DO UPDATE SET posture = excluded.posture, taken_at = excluded.taken_at",
    systemId, monthOf(now), JSON.stringify(posture(systemId)), now.toISOString());
}

/** Posture for a month: live for the current month, else the stored month-end snapshot (null if none was taken). */
export function postureFor(systemId: number, month: string, now = new Date()): { posture: Posture; asOf: string; live: boolean } | null {
  if (month === monthOf(now)) return { posture: posture(systemId), asOf: now.toISOString(), live: true };
  const r = get<{ posture: string; taken_at: string }>("SELECT posture, taken_at FROM conmon_snapshots WHERE system_id = ? AND month = ?", systemId, month);
  return r ? { posture: JSON.parse(r.posture) as Posture, asOf: r.taken_at, live: false } : null;
}

/* ---------- monthly reports to the AO (CA-7 g) ---------- */

export type Report = { id: number; system_id: number; month: string; posture: string; activity: string; summary: string; submitted_by: number; submitter: string; submitted_at: string; acknowledged_by: number | null; acknowledger: string | null; acknowledged_at: string | null; ack_note: string };
const REPORT_SQL = `SELECT r.*, su.username AS submitter, au.username AS acknowledger FROM conmon_reports r LEFT JOIN users su ON su.id = r.submitted_by LEFT JOIN users au ON au.id = r.acknowledged_by`;
export const reportFor = (systemId: number, month: string) => get<Report>(`${REPORT_SQL} WHERE r.system_id = ? AND r.month = ?`, systemId, month) ?? null;
export const reportById = (id: number) => get<Report>(`${REPORT_SQL} WHERE r.id = ?`, id) ?? null;
export const reportsForMonth = (month: string) => all<Report>(`${REPORT_SQL} WHERE r.month = ?`, month);

/** Submit (or update, until acknowledged) the month's report. The posture and activity are frozen into the report. */
export function submitReport(u: User, systemId: number, month: string, summary: string, now = new Date()) {
  if (!hasRole(u, systemId, [...REPORT_ROLES])) throw new Error("Only the ISSM or ISSO can submit the monthly ConMon report.");
  if (month > monthOf(now)) throw new Error("You cannot report on a future month.");
  if (!summary.trim()) throw new Error("Write a short summary for the AO: what changed, what is at risk, and what is being done.");
  const prev = reportFor(systemId, month);
  if (prev?.acknowledged_at) throw new Error("The AO has already acknowledged this month's report.");
  const p = postureFor(systemId, month, now);
  if (!p) throw new Error("No posture snapshot was recorded for that month, so its report cannot be built.");
  const a = activity(systemId, month);
  if (month === monthOf(now)) recordSnapshot(systemId, now);
  run(`INSERT INTO conmon_reports(system_id, month, posture, activity, summary, submitted_by, submitted_at) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(system_id, month) DO UPDATE SET posture = excluded.posture, activity = excluded.activity, summary = excluded.summary, submitted_by = excluded.submitted_by, submitted_at = excluded.submitted_at`,
    systemId, month, JSON.stringify(p.posture), JSON.stringify(a), summary.trim().slice(0, 4000), u.id, now.toISOString());
  audit(u, prev ? "Updated ConMon report" : "Submitted ConMon report", { system: systemId, entity: "conmon_report", id: month });
}

/** The AO (or AODR) acknowledges the report; never the person who submitted it (AC-5). */
export function acknowledgeReport(u: User, systemId: number, month: string, note: string) {
  const r = reportFor(systemId, month);
  if (!r) throw new Error("No report has been submitted for that month.");
  if (r.acknowledged_at) throw new Error("This report is already acknowledged.");
  if (!hasRole(u, systemId, [...ACK_ROLES])) throw new Error("Only the AO or AODR can acknowledge the ConMon report.");
  if (r.submitted_by === u.id) throw new Error("You submitted this report, so another person must acknowledge it (separation of duties, AC-5).");
  run("UPDATE conmon_reports SET acknowledged_by = ?, acknowledged_at = ?, ack_note = ? WHERE id = ?", u.id, new Date().toISOString(), note.trim().slice(0, 2000), r.id);
  audit(u, "Acknowledged ConMon report", { system: systemId, entity: "conmon_report", id: month, details: { note: note.trim() || undefined } });
}

/* ---------- scheduler: refresh this month's snapshot for every live system, hourly ---------- */

function tick() {
  try {
    // One transaction: a commit per system made the hourly refresh hold the server for seconds at a thousand systems.
    tx(() => { for (const s of all<{ id: number }>("SELECT id FROM systems WHERE disposed_at IS NULL")) recordSnapshot(s.id); });
  } catch (e) {
    console.error("[conmon]", e instanceof Error ? e.message : e);
  }
}

type G = typeof globalThis & { __rmfConmonTimer?: NodeJS.Timeout };
export function ensureConmonSnapshots() {
  const g = globalThis as G;
  if (g.__rmfConmonTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfConmonTimer = setInterval(tick, 60 * 60_000);
  g.__rmfConmonTimer.unref?.();
  setTimeout(tick, 90_000).unref?.();
}
