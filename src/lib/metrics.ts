import "server-only";
import { all, get, run } from "./db";
import { audit, type User } from "./auth";
import { daysUntil } from "./rmf";
import { overallImpact, systemStats } from "./systems";
import { visibleSystems } from "./portfolio";
import { systemIdsUnder } from "./orgs";
import { registration } from "./registration";
import { reviewSummary } from "./reviews";
import { scanSummary } from "./scan";
import { privacyPicture } from "./privacy";
import { incidentPicture } from "./incidents";
import { interconnectPicture } from "./interconnect";
import { metrics, snapshotOf, type SysFacts, type Snapshot } from "./metrics-core";
export * from "./metrics-core";

const AUTHORIZED = ["ATO", "ATO with Conditions", "IATT"];

function facts(s: { id: number; conf: string | null; integ: string | null; avail: string | null; ato_status: string; ato_expiration: string | null; conmon_strategy: string }): SysFacts {
  const reg = registration(s.id), sc = scanSummary(s.id), st = systemStats(s.id), pv = privacyPicture(s.id), ip = incidentPicture(s.id), ic = interconnectPicture(s.id).summary;
  const atoDays = daysUntil(s.ato_expiration);
  const cp = get<{ d: string | null }>("SELECT MAX(test_date) AS d FROM contingency_tests WHERE system_id = ? AND kind <> 'Backup restoration test'", s.id)?.d;
  const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  return {
    impact: overallImpact(s), authorized: AUTHORIZED.includes(s.ato_status) && (atoDays == null || atoDays >= 0), atoDays, notAuthorized: s.ato_status === "Not Authorized",
    hva: reg.hva, nss: reg.nss, cloud: !!reg.cloud_model, fisma: reg.updated_at ? reg.fisma_reportable : true,
    assessedWithinYear: !!get("SELECT 1 AS x FROM assessments WHERE system_id = ? AND status = 'Complete' AND COALESCE(end_date, start_date, created_at) >= ?", s.id, yearAgo),
    conmonStrategy: !!s.conmon_strategy.trim(), reviewsCurrent: !reviewSummary(s.id).overdue, scanned: sc.hosts > 0, scansCurrent: sc.hosts > 0 && !sc.stale,
    piaRequired: pv.det.required === true, piaApproved: pv.summary.status === "Approved", cpTestedWithinYear: !!cp && cp >= yearAgo,
    cat1Open: sc.cat1, kevOverdue: sc.kevOverdue, vulnOverdue: sc.overdue, poamOpen: st.poamOpen, poamLate: st.poamLate,
    incidents12mo: get<{ n: number }>("SELECT COUNT(*) AS n FROM incidents WHERE system_id = ? AND detected_at >= ?", s.id, yearAgo)!.n,
    incidentsOpen: ip.open, incidentReportsOverdue: ip.overdueReports, icActive: ic.active, icCurrent: Math.max(0, ic.active - ic.noAgreement - ic.expired),
  };
}

/** Metrics over the live systems the user can see, optionally within a unit and only FISMA-reportable systems. */
export function orgMetrics(u: User, unit: number | null, fismaOnly: boolean) {
  const under = unit ? systemIdsUnder(unit) : null;
  const xs = visibleSystems(u).filter((s) => !s.disposed_at && (!under || under.has(s.id))).map(facts).filter((f) => !fismaOnly || f.fisma);
  return metrics(xs);
}

export type SnapshotRow = { id: number; unit_id: number | null; fisma_only: number; taken_at: string; label: string; taken_by: string | null; data: string };
export const snapshots = (unit: number | null, fismaOnly: boolean) => all<SnapshotRow>(
  "SELECT m.*, u.display_name AS taken_by FROM metrics_snapshots m LEFT JOIN users u ON u.id = m.user_id WHERE m.unit_id IS ? AND m.fisma_only = ? ORDER BY m.taken_at DESC, m.id DESC", unit, fismaOnly ? 1 : 0);
export const snapshotData = (r: SnapshotRow): Snapshot => JSON.parse(r.data);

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
