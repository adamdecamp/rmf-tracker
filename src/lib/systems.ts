import "server-only";
import { forecastTally, dueDayMs } from "./assess-schedule-core";
import { all, get, run, tx, getSetting, setSetting, q } from "./db";
import { perSystem } from "./org-batch";
import { TASKS, TASK_STATUSES, WORKFLOWS, highWater, INFO_TYPES_SEED, type RoleId } from "./rmf";
import { ensureCatalog } from "./catalog";
import { audit } from "./auth";
import { reviewProblem } from "./sod";
import { overlayControls } from "./zt";
import { baselineDrift } from "./baseline-core";
import { cnssiBaselineAt, cnssiBaselineFor } from "./cnssi";
import type { Level as CnssiLevel } from "./cnssi-core";
import { fedrampBaseline } from "./fedramp-baselines";
import { dhsBaseline } from "./dhs-baselines";
import type { DhsLevel } from "./dhs-baselines-core";
import { cmsBaseline, cmsHva } from "./cms-ars";
import type { CmsLevel } from "./cms-ars-core";
import { syncInfoTypes } from "./info-types";
import type { FedrampLevel } from "./fedramp-baselines-core";
import { revName, type Rev } from "./rev";

export function ensureReady() {
  ensureCatalog();
  // Record once that the upgrade to A.U.D.I.T. snapshots deleted the retired integration's stored snapshots (schema v120).
  const retired = getSetting("retired_snapshots_removed");
  if (retired !== undefined && retired !== "") {
    setSetting("retired_snapshots_removed", "");
    audit(null, "Removed stored personnel snapshots of the retired integration on upgrade", { details: { snapshots: Number(retired), replaced_by: "A.U.D.I.T. snapshots (audit_imports)" } });
  }
  if (!get("SELECT 1 AS x FROM info_types LIMIT 1")) {
    tx(() => {
      for (const [code, name, cat, c, i, a] of INFO_TYPES_SEED) run("INSERT INTO info_types(code, name, category, conf, integ, avail) VALUES (?,?,?,?,?,?)", code, name, cat, c, i, a);
    });
  }
  syncInfoTypes();
}

export type System = {
  id: number; name: string; acronym: string | null; description: string; mission: string; system_type: string; lifecycle: string;
  environment: string; boundary: string; interconnections: string; users_description: string; is_ccp: number; privacy_pii: number;
  control_rev: Rev; current_step: string; conf: string | null; integ: string | null; avail: string | null; categorization_justification: string;
  categorization_status: string; baseline: string | null; include_privacy: number; conmon_strategy: string; ato_status: string;
  ato_date: string | null; ato_expiration: string | null; registered_at: string | null; disposed_at: string | null; created_at: string; updated_at: string;
  emass_system_id: number | null; org_unit_id: number | null;
  /** v140: an agency code from AGENCIES, "N/A", or null when not yet answered. */ supported_agency: string | null;
};

export const getSystem = (id: number) => perSystem("getSystem", id, () => get<System>("SELECT * FROM systems WHERE id = ?", id),
  () => new Map(all<System>("SELECT * FROM systems").map((s) => [s.id, s])), undefined);

export function overallImpact(s: Pick<System, "conf" | "integ" | "avail">) {
  return highWater(s.conf, s.integ, s.avail);
}

/** Recompute C/I/A from the system's information types (high-water mark per objective). */
export function recomputeCategorization(systemId: number) {
  const rows = all<{ conf: string; integ: string; avail: string }>("SELECT conf, integ, avail FROM system_info_types WHERE system_id = ?", systemId);
  const c = highWater(...rows.map((r) => r.conf)), i = highWater(...rows.map((r) => r.integ)), a = highWater(...rows.map((r) => r.avail));
  run("UPDATE systems SET conf = ?, integ = ?, avail = ?, updated_at = datetime('now') WHERE id = ?", c, i, a, systemId);
}

export const BASELINES = [
  { id: "nist-low", name: "NIST SP 800-53B Low", revs: ["rev5"] },
  { id: "nist-moderate", name: "NIST SP 800-53B Moderate", revs: ["rev5"] },
  { id: "nist-high", name: "NIST SP 800-53B High", revs: ["rev5"] },
  { id: "rev4-low", name: "NIST SP 800-53 Rev. 4 Low", revs: ["rev4"] },
  { id: "rev4-moderate", name: "NIST SP 800-53 Rev. 4 Moderate", revs: ["rev4"] },
  { id: "rev4-high", name: "NIST SP 800-53 Rev. 4 High", revs: ["rev4"] },
  { id: "cnssi-cia", name: "CNSSI 1253 by C/I/A (NSS, from the categorization)", revs: ["rev5"] },
  { id: "cnssi-low", name: "CNSSI 1253 Low (NSS)", revs: ["rev5"] },
  { id: "cnssi-moderate", name: "CNSSI 1253 Moderate (NSS)", revs: ["rev5"] },
  { id: "cnssi-high", name: "CNSSI 1253 High (NSS)", revs: ["rev5"] },
  { id: "fedramp-low", name: "FedRAMP Rev. 5 Low (legacy)", revs: ["rev5"] },
  { id: "fedramp-li-saas", name: "FedRAMP Rev. 5 Tailored LI-SaaS (legacy)", revs: ["rev5"] },
  { id: "fedramp-moderate", name: "FedRAMP Rev. 5 Moderate (legacy)", revs: ["rev5"] },
  { id: "fedramp-high", name: "FedRAMP Rev. 5 High (legacy)", revs: ["rev5"] },
  { id: "dhs-low", name: "DHS 4300A Low (Attachment CC)", revs: ["rev5"] },
  { id: "dhs-moderate", name: "DHS 4300A Moderate (Attachment CC)", revs: ["rev5"] },
  { id: "dhs-high", name: "DHS 4300A High (Attachment CC)", revs: ["rev5"] },
  { id: "cms-low", name: "CMS ARS 5.2 Low", revs: ["rev5"] },
  { id: "cms-moderate", name: "CMS ARS 5.2 Moderate", revs: ["rev5"] },
  { id: "cms-high", name: "CMS ARS 5.2 High", revs: ["rev5"] },
] as const;
export const OVERLAYS = [
  { id: "privacy", name: "NIST SP 800-53B Privacy Baseline", note: "For systems that process PII.", revs: ["rev5"] },
  { id: "zt-target", name: "DoD Zero Trust Overlay — Target", note: "Controls mapped to the 91 Target-level ZT activities (DoD ZT Overlays v1.1).", revs: ["rev5"] },
  { id: "zt-advanced", name: "DoD Zero Trust Overlay — Target + Advanced", note: "All controls mapped to any of the 152 ZT activities.", revs: ["rev5"] },
  { id: "classified", name: "CNSSI 1253E Att. 5 Classified System Overlay", note: "Controls selected by the Classified System Overlay.", revs: ["rev5"] },
  { id: "cms-hva", name: "CMS ARS 5.2 High Value Asset (HVA) Overlay", note: "The controls CMS marks HVA, for a system designated a High Value Asset.", revs: ["rev5"] },
] as const;
export const baselineName = (id: string | null) => BASELINES.find((b) => b.id === id)?.name ?? "None selected";
const sysRev = (systemId: number): Rev => (get<{ control_rev: Rev }>("SELECT control_rev FROM systems WHERE id = ?", systemId)?.control_rev ?? "rev5");

export function baselineIds(id: string, rev: Rev, cia?: { c: string | null; i: string | null; a: string | null }): string[] {
  const b = BASELINES.find((x) => x.id === id);
  if (!b) throw new Error("Unknown baseline.");
  if (!(b.revs as readonly string[]).includes(rev)) throw new Error(`${b.name} is not available for ${revName(rev)} systems.`);
  if (id.startsWith("fedramp-")) return fedrampBaseline(id.slice(8) as FedrampLevel);
  if (id.startsWith("dhs-")) return dhsBaseline(id.slice(4) as DhsLevel);
  if (id.startsWith("cms-")) return cmsBaseline(id.slice(4) as CmsLevel);
  const [src, lvl] = id.split("-");
  if (src === "cnssi" && lvl === "cia") {
    // CNSSI 1253 selects per objective: the union of what the system's confidentiality, integrity and availability need.
    const ok = (v: string | null | undefined): v is CnssiLevel => v === "Low" || v === "Moderate" || v === "High";
    if (!cia || !ok(cia.c) || !ok(cia.i) || !ok(cia.a)) throw new Error("Categorize the system first: CNSSI 1253 by C/I/A uses its confidentiality, integrity and availability levels.");
    return cnssiBaselineFor({ c: cia.c, i: cia.i, a: cia.a });
  }
  if (src === "cnssi") return cnssiBaselineAt((lvl[0].toUpperCase() + lvl.slice(1)) as CnssiLevel);
  const col = { low: "base_low", moderate: "base_moderate", high: "base_high" }[lvl];
  if (!col) throw new Error("Unknown baseline.");
  return all<{ id: string }>(`SELECT id FROM controls WHERE rev = ? AND ${col} = 1 AND withdrawn = 0`, rev).map((r) => r.id);
}
function overlayIds(id: string, rev: Rev): string[] {
  const o = OVERLAYS.find((x) => x.id === id);
  if (!o) throw new Error("Unknown overlay.");
  if (!(o.revs as readonly string[]).includes(rev)) throw new Error(`${o.name} is published for SP 800-53 Rev. 5 and cannot be applied to a ${revName(rev)} system.`);
  if (id === "privacy") return all<{ id: string }>("SELECT id FROM controls WHERE rev = 'rev5' AND base_privacy = 1 AND withdrawn = 0").map((r) => r.id);
  if (id === "cms-hva") return cmsHva();
  return overlayControls(id as "zt-target" | "zt-advanced" | "classified");
}

/** The controls a baseline selects, with catalog labels and titles, for comparing baselines (not "by C/I/A", which depends on a system). */
export function baselineControls(id: string): { rev: Rev; controls: { id: string; label: string; title: string; sort_id: string }[] } {
  const b = BASELINES.find((x) => x.id === id);
  if (!b || id === "cnssi-cia") throw new Error("Choose a baseline with a fixed level.");
  const rev = b.revs[0] as Rev;
  const want = new Set(baselineIds(id, rev));
  const cat = all<{ id: string; label: string; title: string; sort_id: string }>("SELECT id, label, title, sort_id FROM controls WHERE rev = ? AND withdrawn = 0 ORDER BY family_id, sort_id", rev);
  return { rev, controls: cat.filter((c) => want.has(c.id)) };
}

/** Add controls to a system without overwriting existing implementation data. Unknown/withdrawn IDs are skipped. */
function addControls(systemId: number, ids: string[], origin: string) {
  const known = new Set(all<{ id: string }>("SELECT id FROM controls WHERE rev = ? AND withdrawn = 0", sysRev(systemId)).map((r) => r.id));
  let added = 0, skipped = 0;
  for (const id of new Set(ids)) {
    if (!known.has(id)) { skipped++; continue; }
    const r = run("INSERT INTO system_controls(system_id, control_id, origin) VALUES (?,?,?) ON CONFLICT DO NOTHING", systemId, id, origin);
    added += Number(r.changes);
  }
  return { added, skipped };
}

export function applyBaseline(systemId: number, baseline: string) {
  return tx(() => {
    const s = get<{ conf: string | null; integ: string | null; avail: string | null }>("SELECT conf, integ, avail FROM systems WHERE id = ?", systemId);
    const ids = baselineIds(baseline, sysRev(systemId), s ? { c: s.conf, i: s.integ, a: s.avail } : undefined);
    run("UPDATE systems SET baseline = ?, updated_at = datetime('now') WHERE id = ?", baseline, systemId);
    return addControls(systemId, ids, "baseline");
  });
}
/** The system's controls against what its baseline selects now; null without a baseline. Labels come from the catalog. */
export function baselineCheck(systemId: number): { baseline: string; missing: { id: string; label: string }[]; extra: { id: string; label: string }[]; error?: string } | null {
  const s = get<{ baseline: string | null; conf: string | null; integ: string | null; avail: string | null }>("SELECT baseline, conf, integ, avail FROM systems WHERE id = ?", systemId);
  if (!s?.baseline) return null;
  const rev = sysRev(systemId);
  let ids: string[];
  try { ids = baselineIds(s.baseline, rev, { c: s.conf, i: s.integ, a: s.avail }); } catch (e) { return { baseline: s.baseline, missing: [], extra: [], error: (e as Error).message }; }
  const cat = all<{ id: string; label: string }>("SELECT id, label FROM controls WHERE rev = ? AND withdrawn = 0", rev);
  const label = new Map(cat.map((c) => [c.id, c.label]));
  const d = baselineDrift(ids, all<{ control_id: string; origin: string; included: number }>("SELECT control_id, origin, included FROM system_controls WHERE system_id = ?", systemId), new Set(label.keys()));
  const lab = (id: string) => ({ id, label: label.get(id) ?? id });
  return { baseline: s.baseline, missing: d.missing.map(lab), extra: d.extra.map(lab) };
}

export function applyOverlay(systemId: number, overlay: string) {
  return tx(() => {
    const ids = overlayIds(overlay, sysRev(systemId));
    if (overlay === "privacy") run("UPDATE systems SET include_privacy = 1 WHERE id = ?", systemId);
    return addControls(systemId, ids, overlay === "privacy" ? "privacy" : `overlay:${overlay}`);
  });
}

export type SysControlRow = {
  system_id: number; control_id: string; origin: string; included: number; tailoring_justification: string; control_type: string;
  inherited_from: number | null; offered_as_common: number; impl_status: string; impl_statement: string; responsible_role: string;
  param_values: string; planned_date: string | null; assess_status: string; last_assessed: string | null; assess_frequency_days: number;
  updated_at: string; label: string; title: string; family_id: string; sort_id: string; parent_id: string | null;
  inherited_status: string | null; inherited_assess: string | null; provider_name: string | null;
  provider_id: number | null; provider_statement: string; customer_responsibility: string; owner_id: number | null;
  reassess_change_id: number | null;
  /** Where the statement was copied from ("system:12" or "org") and when, while nobody has reviewed it for this system. */
  copied_from: string | null; copied_at: string | null;
};

/** System controls joined to the catalog, resolving status from the common control provider when inherited. */
export function systemControls(systemId: number, where = "", ...params: (string | number)[]) {
  return all<SysControlRow>(
    `SELECT sc.*, c.label, c.title, c.family_id, c.sort_id, c.parent_id,
       CASE WHEN sc.control_type = 'Common' THEN p.impl_status END AS inherited_status,
       CASE WHEN sc.control_type = 'Common' THEN p.assess_status END AS inherited_assess,
       COALESCE(ps.name, ep.name) AS provider_name
     FROM system_controls sc JOIN controls c ON c.id = sc.control_id
     LEFT JOIN system_controls p ON p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     LEFT JOIN systems ps ON ps.id = sc.inherited_from
     LEFT JOIN external_providers ep ON ep.id = sc.provider_id AND ep.system_id = sc.system_id
     WHERE sc.system_id = ? ${where}
     ORDER BY c.family_id, c.sort_id`,
    systemId, ...params,
  );
}

export const effImpl = (r: SysControlRow) => (r.control_type === "Common" && r.inherited_status) || r.impl_status;
export const effAssess = (r: SysControlRow) => (r.control_type === "Common" && r.inherited_assess) || r.assess_status;

/** Only the columns systemStats counts, with the provider's statuses for inherited controls: no catalog join and none of
 * the long text (statements, parameters), since the portfolio, metrics and ConMon pages run it for every system. */
type StatRow = Pick<SysControlRow, "included" | "control_type" | "impl_status" | "assess_status" | "last_assessed" | "assess_frequency_days" | "planned_date" | "inherited_status" | "inherited_assess">;
const statRows = (systemId: number) => all<StatRow>(
  `SELECT sc.included, sc.control_type, sc.impl_status, sc.assess_status, sc.last_assessed, sc.assess_frequency_days, sc.planned_date,
     CASE WHEN sc.control_type = 'Common' THEN p.impl_status END AS inherited_status,
     CASE WHEN sc.control_type = 'Common' THEN p.assess_status END AS inherited_assess
   FROM system_controls sc LEFT JOIN system_controls p ON p.system_id = sc.inherited_from AND p.control_id = sc.control_id
   WHERE sc.system_id = ? AND sc.included = 1`, systemId);

export function systemStats(systemId: number) {
  const rows = statRows(systemId) as SysControlRow[];
  // Implementation and assessment tallies in one pass (the portfolio and metrics pages run this for every system).
  const impl: Record<string, number> = {}, assess: Record<string, number> = {};
  for (const r of rows) { const i = effImpl(r), a = effAssess(r); impl[i] = (impl[i] ?? 0) + 1; assess[a] = (assess[a] ?? 0) + 1; }
  const done = (impl["Implemented"] ?? 0) + (impl["Alternative Implementation"] ?? 0) + (impl["Not Applicable"] ?? 0);
  const now = Date.now();
  // One pass over the controls for overdue, due within 30 days and the forecast (the Assess step's rule: whole days, UTC);
  // the portfolio runs this for every system, so each control's date is read once.
  const DAY = 86400000, tally = forecastTally(new Date(now).toISOString().slice(0, 10)), soon0 = tally.today0 + 30 * DAY;
  let overdue = 0, dueSoon = 0, implLate = 0, implNoDate = 0;
  const todayIso = new Date(now).toISOString().slice(0, 10);
  for (const r of rows) {
    // The system's own controls not yet implemented: past their planned date, or with none (inherited ones are the provider's).
    if (r.control_type !== "Common" && (r.impl_status === "Planned" || r.impl_status === "Partially Implemented" || r.impl_status === "Not Implemented")) {
      if (!r.planned_date) implNoDate++; else if (r.planned_date.slice(0, 10) < todayIso) implLate++;
    }
    if (!r.last_assessed) { tally.add(null); continue; }
    const due = dueDayMs(r.last_assessed, r.assess_frequency_days);
    if (due < tally.today0) overdue++; else if (due <= soon0) dueSoon++;
    tally.add(due);
  }
  const poam = get<{ open: number; late: number; high: number }>(
    `SELECT SUM(status IN ('Open','Ongoing')) AS open, SUM(status IN ('Open','Ongoing') AND scheduled_completion < date('now')) AS late,
       SUM(status IN ('Open','Ongoing') AND severity IN ('High','Very High')) AS high FROM poam_items WHERE system_id = ?`, systemId)!;
  return {
    total: rows.length, impl, assess, implemented: done, satisfiedNa: (assess["Satisfied"] ?? 0) + (assess["Not Applicable"] ?? 0), implPct: rows.length ? Math.round((done / rows.length) * 100) : 0,
    satisfied: assess["Satisfied"] ?? 0, ots: assess["Other Than Satisfied"] ?? 0, notAssessed: assess["Not Assessed"] ?? 0,
    assessPct: rows.length ? Math.round((((assess["Satisfied"] ?? 0) + (assess["Not Applicable"] ?? 0)) / rows.length) * 100) : 0,
    overdueAssessments: overdue, dueSoonAssessments: dueSoon, implLate, implNoDate, assessForecast: tally.f, poamOpen: poam.open ?? 0, poamLate: poam.late ?? 0, poamHigh: poam.high ?? 0,
  };
}

export type DashStats = { total: number; implPct: number; assessPct: number; satisfied: number; ots: number; notAssessed: number; poamOpen: number; poamLate: number };
const NO_STATS: DashStats = { total: 0, implPct: 0, assessPct: 0, satisfied: 0, ots: 0, notAssessed: 0, poamOpen: 0, poamLate: 0 };

/**
 * The figures the dashboard's systems table takes from systemStats, for every system in two grouped queries: the same
 * rules (selected controls; an inherited control takes the provider's statuses when it has them), without the dates and
 * the forecast the dashboard doesn't show. A system with no controls and no POA&M items gets zeros, as systemStats gives.
 */
export function dashboardStats(): (systemId: number) => DashStats {
  const eff = (col: string) => `CASE WHEN sc.control_type = 'Common' AND COALESCE(p.${col}, '') <> '' THEN p.${col} ELSE sc.${col} END`;
  const ctl = new Map(all<{ system_id: number; total: number; done: number; sat: number; na: number; ots: number; nas: number }>(
    `SELECT sc.system_id, COUNT(*) AS total,
       SUM(${eff("impl_status")} IN ('Implemented','Alternative Implementation','Not Applicable')) AS done,
       SUM(${eff("assess_status")} = 'Satisfied') AS sat, SUM(${eff("assess_status")} = 'Not Applicable') AS na,
       SUM(${eff("assess_status")} = 'Other Than Satisfied') AS ots, SUM(${eff("assess_status")} = 'Not Assessed') AS nas
     FROM system_controls sc LEFT JOIN system_controls p ON sc.control_type = 'Common' AND p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     WHERE sc.included = 1 GROUP BY sc.system_id`).map((r) => [r.system_id, r]));
  const poam = new Map(all<{ system_id: number; open: number; late: number }>(
    `SELECT system_id, SUM(status IN ('Open','Ongoing')) AS open, SUM(status IN ('Open','Ongoing') AND scheduled_completion < date('now')) AS late
     FROM poam_items GROUP BY system_id`).map((r) => [r.system_id, r]));
  return (id) => {
    const c = ctl.get(id), q = poam.get(id);
    if (!c && !q) return NO_STATS;
    const total = c?.total ?? 0;
    return {
      total, implPct: total ? Math.round(((c!.done ?? 0) / total) * 100) : 0, assessPct: total ? Math.round((((c!.sat ?? 0) + (c!.na ?? 0)) / total) * 100) : 0,
      satisfied: c?.sat ?? 0, ots: c?.ots ?? 0, notAssessed: c?.nas ?? 0, poamOpen: q?.open ?? 0, poamLate: q?.late ?? 0,
    };
  };
}

/** The counts ConMon's posture takes from systemStats, worked out in SQL with no rows brought back: the same rules
 * (an inherited control takes the provider's statuses when it has them; due is the last assessment's day plus the
 * frequency, UTC; a blank date counts as none), without the forecast. The ConMon page runs it for every system. */
export function postureStats(systemId: number) {
  // Today is bound once rather than date('now') for every control; the due day is julian-day arithmetic, which SQLite
  // does without formatting a date string per control (the ConMon page runs this for every system).
  const today = new Date().toISOString().slice(0, 10), jd = Date.parse(today) / 86_400_000 + 2440587.5;
  type R = { total: number; satna: number; overdue: number | null; impl_late: number | null; impl_no_date: number | null };
  const sql = (where: string, group: string) => `SELECT ${group ? "sc.system_id, " : ""}COUNT(*) AS total,
       SUM(CASE WHEN sc.control_type = 'Common' AND COALESCE(p.assess_status, '') <> '' THEN p.assess_status ELSE sc.assess_status END IN ('Satisfied','Not Applicable')) AS satna,
       SUM(julianday(substr(sc.last_assessed, 1, 10)) + sc.assess_frequency_days < ?) AS overdue,
       SUM(sc.control_type <> 'Common' AND sc.impl_status IN ('Planned','Partially Implemented','Not Implemented') AND COALESCE(sc.planned_date, '') <> '' AND substr(sc.planned_date, 1, 10) < ?) AS impl_late,
       SUM(sc.control_type <> 'Common' AND sc.impl_status IN ('Planned','Partially Implemented','Not Implemented') AND COALESCE(sc.planned_date, '') = '') AS impl_no_date
     FROM system_controls sc LEFT JOIN system_controls p ON sc.control_type = 'Common' AND p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     WHERE ${where}sc.included = 1 ${group}`;
  const r = perSystem("postureStats", systemId, () => get<R>(sql("sc.system_id = ? AND ", ""), jd, today, systemId)!,
    () => new Map(all<R & { system_id: number }>(sql("", "GROUP BY sc.system_id"), jd, today).map((x) => [x.system_id, x])), { total: 0, satna: 0, overdue: null, impl_late: null, impl_no_date: null });
  const poamSql = (where: string, group: string) => `SELECT ${group ? "system_id, " : ""}SUM(status IN ('Open','Ongoing')) AS open, SUM(status IN ('Open','Ongoing') AND scheduled_completion < ?) AS late,
       SUM(status IN ('Open','Ongoing') AND severity IN ('High','Very High')) AS high FROM poam_items ${where} ${group}`;
  type P = { open: number | null; late: number | null; high: number | null };
  const poam = perSystem("postureStats.poam", systemId, () => get<P>(poamSql("WHERE system_id = ?", ""), today, systemId)!,
    () => new Map(all<P & { system_id: number }>(poamSql("", "GROUP BY system_id"), today).map((x) => [x.system_id, x])), { open: null, late: null, high: null });
  return {
    total: r.total, assessPct: r.total ? Math.round(((r.satna ?? 0) / r.total) * 100) : 0, overdueAssessments: r.overdue ?? 0,
    implLate: r.impl_late ?? 0, implNoDate: r.impl_no_date ?? 0, poamOpen: poam.open ?? 0, poamLate: poam.late ?? 0, poamHigh: poam.high ?? 0,
  };
}

export function taskStatuses(systemId: number) {
  const m = new Map(all<{ task_id: string; status: string; notes: string; updated_at: string | null }>("SELECT * FROM task_status WHERE system_id = ?", systemId).map((r) => [r.task_id, r]));
  return m;
}
export function setTask(systemId: number, taskId: string, status: string, userId: number, notes?: string) {
  if (!TASKS.some((t) => t.id === taskId)) throw new Error("Unknown task");
  if (!(TASK_STATUSES as readonly string[]).includes(status)) throw new Error("Choose a task status.");
  run(
    `INSERT INTO task_status(system_id, task_id, status, notes, updated_by, updated_at) VALUES (?,?,?,?,?,datetime('now'))
     ON CONFLICT(system_id, task_id) DO UPDATE SET status = excluded.status, notes = COALESCE(?, notes), updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    systemId, taskId, status, notes ?? "", userId, notes ?? null,
  );
}

export function stepProgress(systemId: number) {
  const st = taskStatuses(systemId);
  const out: Record<string, { done: number; total: number }> = {};
  for (const t of TASKS.filter((x) => x.level === "system")) {
    const o = (out[t.step] ??= { done: 0, total: 0 });
    o.total++;
    const s = st.get(t.id)?.status;
    if (s === "Complete" || s === "Not Applicable") o.done++;
  }
  return out;
}

/* ---------- Workflows ---------- */

export type Workflow = { id: number; system_id: number; kind: string; stage: number; status: string; submitted_by: number; submitted_at: string; closed_at: string | null; ref_id: number | null };

export const activeWorkflow = (systemId: number, kind: string) =>
  get<Workflow>("SELECT * FROM workflows WHERE system_id = ? AND kind = ? AND status = 'In Review' ORDER BY id DESC LIMIT 1", systemId, kind);
export const lastWorkflow = (systemId: number, kind: string) => perSystem(`lastWorkflow:${kind}`, systemId,
  () => get<Workflow>("SELECT * FROM workflows WHERE system_id = ? AND kind = ? ORDER BY id DESC LIMIT 1", systemId, kind),
  () => { const m = new Map<number, Workflow>(); for (const w of all<Workflow>("SELECT * FROM workflows WHERE kind = ? ORDER BY system_id, id DESC", kind)) if (!m.has(w.system_id)) m.set(w.system_id, w); return m; }, undefined);

export function workflowEvents(id: number) {
  return all<{ stage: number; role: string; action: string; comment: string; at: string; display_name: string }>(
    "SELECT e.*, u.display_name FROM workflow_events e LEFT JOIN users u ON u.id = e.user_id WHERE workflow_id = ? ORDER BY e.id", id);
}

/** Workflows waiting on a stage role this user holds. A decommissioned system's open reviews drop out of the queue, as its changes do. */
export function myQueue(userId: number, isAdmin: boolean) {
  const open = all<Workflow & { system_name: string }>("SELECT w.*, s.name AS system_name FROM workflows w JOIN systems s ON s.id = w.system_id WHERE w.status = 'In Review' AND s.disposed_at IS NULL ORDER BY w.submitted_at");
  return open.filter((w) => {
    const role = WORKFLOWS[w.kind]?.stages[w.stage];
    if (!role) return false;
    if (!isAdmin && !get("SELECT 1 AS x FROM effective_roles WHERE system_id = ? AND user_id = ? AND role = ?", w.system_id, userId, role)) return false;
    // Not waiting on someone who submitted it or approved an earlier stage: another person has to act (AC-5).
    return !reviewProblem(userId, w.id);
  });
}

export const stageRole = (w: Workflow): RoleId | undefined => WORKFLOWS[w.kind]?.stages[w.stage];

/** Whether anyone other than `except` holds this role on the system (directly or through a unit), so a review stage has someone to act on it. */
export const roleHeldByOthers = async (systemId: number, role: string, except: number | null) =>
  !!(await q.get("SELECT 1 AS x FROM effective_roles WHERE system_id = ? AND role = ? AND user_id IS NOT ?", systemId, role, except));
