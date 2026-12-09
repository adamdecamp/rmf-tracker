import { enabledModules } from "./modules";
import { ctlEvidenceGapCount } from "./ctl-evidence";
import { ownerPicture } from "./ownership";
import { findingCounts } from "./findings";
import "server-only";
import { all, get, run } from "./db";
import { audit, type User } from "./auth";
import { daysUntil } from "./rmf";
import { overallImpact, systemStats } from "./systems";
import { visibleSystems, baselineFieldsFor } from "./portfolio";
import { baselineFamily } from "./portfolio-core";
import type { System } from "./systems";
import { systemIdsUnder } from "./orgs";
import { registrationPicture, isDod } from "./registration";
import { reviewSummary } from "./reviews";
import { scanCounts } from "./scan";
import { privacyPicture } from "./privacy";
import { incidentPicture, reportHours } from "./incidents";
import { incidentFacts } from "./incident-core";
import { poamFacts } from "./poam-org-core";
import { remediationTimelines } from "./remediation";
import type { Timelines } from "./remediation-core";
import { conditionSummary, type Condition } from "./ato-conditions-core";
import { interconnectPicture } from "./interconnect";
import { components, seenHosts, unmanagedHosts, hardwareCoverage } from "./inventory";
import { metrics, forModules, snapshotOf, integFindingFacts, type SysFacts, type Snapshot, type IntegFacts, type FwFacts } from "./metrics-core";
import { systemStandings } from "./frameworks";
import { latestSsp } from "./ssp171";
import { sspDue } from "./ssp171-core";
import { scopePicture } from "./cmmc-scope";
import { lifecycle, target as fwTarget } from "./frameworks-core";

import { cryptoItems, cryptoMetricFacts } from "./crypto";
import { systemDirectives, DONE } from "./directives";
import { iaPicture } from "./niap";
import { maintenancePicture } from "./maintenance";
import { certPicture } from "./certs";
import { facilityPicture } from "./facility";
import { auditEvidence } from "./audit-status";
import { systemPersonnel, eligibilityNeeded } from "./personnel";
/** A system's required frameworks, as the metrics count them. */
export function fwFacts(systemId: number, today = new Date().toISOString().slice(0, 10)): FwFacts {
  const req = systemStandings(systemId, today);
  const needs = req.filter((r) => r.target !== "cmmc-l1");
  const rev = needs.length && needs.every((r) => r.target === "nist-171r3") ? "r3" : "r2";
  const cmmc = req.some((r) => r.t.level);
  const affirmDue = req.filter((r) => {
    const v = r.standing.via, t = v ? fwTarget(v.target) : undefined;
    if (!v || !t?.level || (r.standing.state !== "Met" && r.standing.state !== "Conditional")) return false;
    const d = lifecycle(t, v.dates, v.affirmed, today).affirmDue;
    return !!d && d <= today;
  }).length;
  return {
    required: req.length, met: req.filter((r) => r.standing.state === "Met" || (r.standing.state === "Assessed" && r.standing.tone === "ok")).length,
    conditional: req.filter((r) => r.standing.state === "Conditional").length, cmmc, affirmDue,
    planNeeded: needs.length > 0, planCurrent: needs.length > 0 && sspDue(latestSsp(systemId, rev), today).state !== "Overdue" && !!latestSsp(systemId, rev),
    scopeGaps: cmmc ? (() => { const sc = scopePicture(systemId); return sc.gaps.length + sc.espProblems; })() : 0,
    reqMet: req.reduce((a, r) => a + (r.standing.via ? r.standing.via.met + r.standing.via.na : 0), 0),
    reqTotal: req.reduce((a, r) => a + (r.standing.via?.total ?? 0), 0),
    scores110: req.flatMap((r) => (r.standing.via?.max === 110 && r.standing.via.score != null ? [r.standing.via.score] : [])),
  };
}
export * from "./metrics-core";

const AUTHORIZED = ["ATO", "ATO with Conditions", "IATT"];

/** Security tool figures for one system, or connected: false when no connector or tool data is tied to it. */
export function integFacts(systemId: number): IntegFacts {
  const connectors = get<{ n: number; failing: number }>(`SELECT COUNT(*) AS n, SUM(CASE WHEN enabled = 1 AND last_error IS NOT NULL AND (last_success_at IS NULL OR last_attempt_at > last_success_at) THEN 1 ELSE 0 END) AS failing
    FROM integ_connectors WHERE system_id = ? AND impl != 'analyst'`, systemId)!;
  const assets = get<{ n: number }>("SELECT COUNT(*) AS n FROM integ_assets WHERE system_id = ? AND merged_into IS NULL", systemId)!.n;
  const today = new Date().toISOString().slice(0, 10);
  const f = integFindingFacts(all("SELECT type, severity, status, kev, due_date, first_seen, verified_at FROM integ_findings WHERE system_id = ?", systemId) as never, today);
  // Components and hosts seen only: the whole inventory picture would read every scan finding again for unsupported software, which this doesn't use.
  const comps = components(systemId), hosts = seenHosts(systemId);
  const cov = hardwareCoverage(comps, hosts, today, 30);
  return { connected: connectors.n > 0 || assets > 0, ...f, hardware: cov.length, vulnCovered: cov.filter((r) => r.state.vuln === "Current").length,
    agentCovered: cov.filter((r) => r.state.endpoint === "Current").length, unmanaged: unmanagedHosts(comps, hosts).length, connectorsFailing: connectors.failing ?? 0 };
}

function facts(s: System, blf: ReturnType<typeof baselineFieldsFor>, tl: Timelines, scanOf: ReturnType<typeof scanCounts>): SysFacts {
  const b = blf(s);
  const rgp = registrationPicture(s.id), reg = rgp.reg, sc = scanOf(s.id), st = systemStats(s.id), pv = privacyPicture(s.id), ip = incidentPicture(s.id), ic = interconnectPicture(s.id).summary;
  const atoDays = daysUntil(s.ato_expiration);
  const cp = get<{ d: string | null }>("SELECT MAX(test_date) AS d FROM contingency_tests WHERE system_id = ? AND kind <> 'Backup restoration test'", s.id)?.d;
  const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  return {
    impact: overallImpact(s), authorized: AUTHORIZED.includes(s.ato_status) && (atoDays == null || atoDays >= 0), atoDays, notAuthorized: s.ato_status === "Not Authorized",
    hva: reg.hva, nss: reg.nss, cloud: !!reg.cloud_model, fisma: reg.updated_at ? reg.fisma_reportable : true, operatedBy: reg.operated_by,
    maint: (() => {
      const m = maintenancePicture(s.id), since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
      return { records: m.summary.total, attention: m.summary.attention, noMfa90: m.list.filter((r) => r.mode === "Nonlocal (remote)" && !r.mfa && r.performed_on >= since).length };
    })(),
    dod: isDod(reg) ? { csspCurrent: rgp.cssp.status === "Current" || rgp.cssp.status === "Expiring", disn: reg.networks.some((x) => x === "NIPRNet" || x === "SIPRNet"), disnCurrent: rgp.conn.status === "Current" || rgp.conn.status === "Expiring" } : undefined,
    assessedWithinYear: !!get("SELECT 1 AS x FROM assessments WHERE system_id = ? AND status = 'Complete' AND COALESCE(end_date, start_date, created_at) >= ?", s.id, yearAgo),
    conmonStrategy: !!s.conmon_strategy.trim(), reviewsCurrent: !reviewSummary(s.id).overdue, scanned: sc.hosts > 0, scansCurrent: sc.hosts > 0 && !sc.stale,
    piaRequired: pv.det.required === true, piaApproved: pv.summary.status === "Approved", cpTestedWithinYear: !!cp && cp >= yearAgo,
    cat1Open: sc.cat1, kevOverdue: sc.kevOverdue, vulnOverdue: sc.overdue, poamOpen: st.poamOpen, poamLate: st.poamLate,
    ...(() => { const o = ownerPicture(s.id), all = [...o.poam, ...o.controls]; return { poamUnownedHigh: all.filter((x) => x.gap === "No owner").length, ownerOrphaned: all.filter((x) => x.gap !== "No owner").length }; })(),
    incidents12mo: get<{ n: number }>("SELECT COUNT(*) AS n FROM incidents WHERE system_id = ? AND detected_at >= ?", s.id, yearAgo)!.n,
    incidentsOpen: ip.open, incidentReportsOverdue: ip.overdueReports, icActive: ic.active, icCurrent: Math.max(0, ic.active - ic.noAgreement - ic.expired),
    integ: integFacts(s.id),
    cpx: (() => {
      const prof = get<{ plan_approved_on: string | null }>("SELECT plan_approved_on FROM contingency_profiles WHERE system_id = ?", s.id);
      const bk = get<{ d: string | null }>("SELECT MAX(test_date) AS d FROM contingency_tests WHERE system_id = ? AND kind = 'Backup restoration test'", s.id)?.d;
      const last = get<{ result: string | null }>("SELECT result FROM contingency_tests WHERE system_id = ? AND kind <> 'Backup restoration test' AND result IS NOT NULL ORDER BY test_date DESC, id DESC LIMIT 1", s.id);
      return { planCurrent: !!prof?.plan_approved_on && prof.plan_approved_on >= yearAgo, backupTested: !!bk && bk >= yearAgo, lastResult: last?.result ?? "", icExpiring: ic.expiring, privacyOverdue: pv.summary.review === "Overdue" };
    })(),
    cm: (() => {
      const now = new Date(), last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7), today = now.toISOString().slice(0, 10);
      const r = get<{ acknowledged_at: string | null }>("SELECT acknowledged_at FROM conmon_reports WHERE system_id = ? AND month = ? ORDER BY id DESC LIMIT 1", s.id, last);
      return { reportedLast: !!r, acknowledgedLast: !!r?.acknowledged_at,
        evidenceOverdue: get<{ n: number }>("SELECT COUNT(*) AS n FROM evidence_requests WHERE system_id = ? AND status IN ('Open', 'Returned') AND due_date IS NOT NULL AND due_date < ?", s.id, today)!.n };
    })(),
    auth: (() => { const c = conditionSummary(all<Condition>("SELECT * FROM ato_conditions WHERE system_id = ?", s.id), new Date().toISOString().slice(0, 10)); return { status: s.ato_status, condOpen: c.open, condOverdue: c.overdue }; })(),
    poam: poamFacts(all(`SELECT severity, status, scheduled_completion, created_at, completed_at, acceptance_expires, (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = poam_items.id AND m.status <> 'Complete' AND m.due_date IS NOT NULL AND substr(m.due_date, 1, 10) < date('now')) AS ms_overdue FROM poam_items WHERE system_id = ?`, s.id) as never, new Date().toISOString().slice(0, 10), tl),
    inc: incidentFacts(all("SELECT category, pii, stage, detected_at, reported_at, closed_at FROM incidents WHERE system_id = ?", s.id) as never, reportHours(), Date.now()),
    fw: fwFacts(s.id),
    ctl: { total: st.total, implemented: st.implemented, satisfied: st.satisfiedNa, ots: st.ots, notAssessed: st.notAssessed, overdue: st.overdueAssessments, dueSoon: st.dueSoonAssessments, implLate: st.implLate, implNoDate: st.implNoDate, ...(() => { const f = findingCounts(s.id); return { otsUntracked: f.untracked, regressed: f.regressed, evidenceGaps: ctlEvidenceGapCount(s.id) }; })() },
    bl: { family: baselineFamily(s.baseline), missing: b.baselineMissing ?? 0, agency: !!b.agencyFreqSource, agencyShort: b.agencyFreqShort ?? 0 },
    crypto: cryptoMetricFacts(cryptoItems(s.id), new Date().toISOString().slice(0, 10)),
    certs: (() => { const x = certPicture(s.id).summary; return { inUse: x.inUse, expired: x.expired, expiring: x.expiring }; })(),
    classified: (() => {
      const fp = facilityPicture(s.id);
      if (!eligibilityNeeded(fp.classification)) return undefined;
      const pp = systemPersonnel(s.id);
      return { facilities: fp.rows.filter((r) => r.f.status === "In use").length, facilityProblems: fp.problems.length, holders: pp.rows.length, notCleared: pp.bad };
    })(),
    acct: (() => {
      const ev = auditEvidence(s.id);
      if (!ev.snaps.length) return undefined;
      const act = ev.evals.filter((e) => !e.user.disabled), priv = act.filter((e) => e.privileged);
      const items = act.flatMap((e) => e.required.map((k) => e.status[k]?.status));
      return { active: act.length, compliant: act.filter((e) => e.compliant).length, privActive: priv.length, privCompliant: priv.filter((e) => e.compliant).length,
        overdue: items.filter((x) => x === "Overdue").length, missing: items.filter((x) => x === "Missing").length,
        oldestDays: Math.floor((Date.now() - Date.parse(ev.oldest!)) / 86_400_000) };
    })(),
    ia: (() => { const p = iaPicture(s.id); return { total: p.summary.total, ok: p.summary.ok, evaluated: p.summary.evaluated, required: p.required }; })(),
    dir: (() => {
      const xs = systemDirectives(s.id), open = xs.filter((x) => x.d.status !== "Closed");
      const done = xs.filter((x) => DONE.has(x.r.status) && x.r.completed_on);
      return {
        open: open.length, done: open.filter((x) => x.k.state === "Done").length, late: open.filter((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged").length,
        notMet: open.filter((x) => x.k.state === "Not met").length, finished: done.length,
        onTime: done.filter((x) => { const due = x.r.extension_to || x.d.comply_due; return !due || x.r.completed_on! <= due; }).length,
      };
    })(),
  };
}

/** Metrics over the live systems the user can see, optionally within a unit and only FISMA-reportable systems. */
export function orgMetrics(u: User, unit: number | null, fismaOnly: boolean) {
  const under = unit ? systemIdsUnder(unit) : null;
  const blf = baselineFieldsFor(), tl = remediationTimelines(), scanOf = scanCounts();
  const xs = visibleSystems(u).filter((s) => !s.disposed_at && (!under || under.has(s.id))).map((s) => facts(s, blf, tl, scanOf)).filter((f) => !fismaOnly || f.fisma);
  return forModules(metrics(xs), enabledModules());
}

export type SnapshotRow = { id: number; unit_id: number | null; fisma_only: number; taken_at: string; label: string; taken_by: string | null; data: string };
export const snapshots = (unit: number | null, fismaOnly: boolean) => all<SnapshotRow>(
  "SELECT m.*, u.display_name AS taken_by FROM metrics_snapshots m LEFT JOIN users u ON u.id = m.user_id WHERE m.unit_id IS ? AND m.fisma_only = ? ORDER BY m.taken_at DESC, m.id DESC", unit, fismaOnly ? 1 : 0);
export const snapshotData = (r: SnapshotRow): Snapshot => JSON.parse(r.data);
/**
 * The snapshots a user may compare with. Administrators take them over every system, so only administrators see them:
 * anyone else's figures cover only the systems they can see, and a change against every system's figures would mislead.
 */
export const snapshotsFor = (u: User, unit: number | null, fismaOnly: boolean): SnapshotRow[] => (u.is_admin ? snapshots(unit, fismaOnly) : []);

/** Save the current figures for comparison later (administrators, who see every system). */
export function saveSnapshot(u: User, unit: number | null, fismaOnly: boolean, label: string) {
  if (!u.is_admin) throw new Error("Only an administrator can save a metrics snapshot, so it covers every system.");
  const data = snapshotOf(orgMetrics(u, unit, fismaOnly));
  const id = Number(run("INSERT INTO metrics_snapshots(unit_id, fisma_only, label, user_id, data) VALUES (?,?,?,?,?)", unit, fismaOnly ? 1 : 0, label.trim().slice(0, 100), u.id, JSON.stringify(data)).lastInsertRowid);
  audit(u, "Saved metrics snapshot", { entity: "metrics_snapshot", id, details: { unit, fismaOnly, label: label.trim() || undefined } });
  return id;
}

export function deleteSnapshot(u: User, id: number) {
  if (!u.is_admin) throw new Error("Only an administrator can delete a snapshot.");
  if (!run("DELETE FROM metrics_snapshots WHERE id = ?", id).changes) throw new Error("Snapshot not found.");
  audit(u, "Deleted metrics snapshot", { entity: "metrics_snapshot", id });
}
