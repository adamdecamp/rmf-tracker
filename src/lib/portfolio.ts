import { enabledModules } from "./modules";
import { assessProgressPicture } from "./assess-progress";
import { findingCounts } from "./findings";
import { inheritPicture } from "./inherit";
import { msPicture } from "./poam-ms";
import { ownerPicture } from "./ownership";
import { ownerGapCount } from "./ownership-core";
import { ctlEvidenceGapCount } from "./ctl-evidence";
import { poamAcceptPicture } from "./poam-accept";
import { remediationTimelines } from "./remediation";
import "server-only";
import { all, get } from "./db";
import { visibleSystemIds, type User } from "./auth";
import { systemStats, dashboardStats, overallImpact, baselineIds, baselineName, type System } from "./systems";
import { frequencyPlan } from "./agency-frequency";
import { ztTargetReady } from "./zt";
import { auditEvidence } from "./audit-status";
import { daysUntil } from "./rmf";
import { orgBatch } from "./org-batch";

export function visibleSystems(u: User): System[] {
  const ids = visibleSystemIds(u);
  const rows = all<System>("SELECT * FROM systems ORDER BY disposed_at IS NOT NULL, name");
  return ids === "all" ? rows : rows.filter((s) => ids.includes(s.id));
}

export function portfolio(u: User) {
  const ztOn = enabledModules().has("zerotrust"), stats = dashboardStats();
  return orgBatch(() => visibleSystems(u).map((s) => {
    const st = stats(s.id);
    const rap = auditEvidence(s.id);
    const active = rap.evals.filter((e) => !e.user.disabled);
    return {
      s, st, impact: overallImpact(s), atoDays: daysUntil(s.ato_expiration),
      // Only the Target level shows; the Zero Trust module's pages roll up the rest.
      ztTarget: ztOn && st.total ? ztTargetReady(s.id) : null,
      auditPct: active.length ? Math.round((active.filter((e) => e.compliant).length / active.length) * 100) : null,
      auditAge: rap.oldest ? Math.floor((Date.now() - Date.parse(rap.oldest)) / 86400000) : null,
      fws: systemStandings(s.id),
    };
  }));
}

/* ---------- portfolio report ---------- */

import { privacyPicture } from "./privacy";
import { interconnectPicture } from "./interconnect";
import { reviewSummary } from "./reviews";
import { scanCounts } from "./scan";
import { stigSummaries } from "./stig";
import { inventorySummaries } from "./inventory";
import { rowForModules, type PortfolioRow } from "./portfolio-core";
import { registrationPicture } from "./registration";
import { schedulePicture } from "./schedule";
import { systemStandings } from "./frameworks";
import { conditionsFor } from "./ato-conditions";
import { conditionSummary } from "./ato-conditions-core";

import { cryptoItems, cryptoPosture } from "./crypto";
import { systemDirectives } from "./directives";
import { iaPicture } from "./niap";
import { appointmentPicture } from "./appointments";
import { inheritanceProblems } from "./crm";
import { ppsmPicture } from "./ppsm";
import { certPicture } from "./certs";
import { facilityPicture } from "./facility";
import { systemPersonnel, disabledRoleHolders } from "./personnel";
function schedFields(systemId: number): Partial<PortfolioRow> {
  const p = schedulePicture(systemId);
  if (!p.ms.length) return {};
  return { forecastDecision: p.forecast?.date ?? null, milestonesLate: [...p.states.values()].filter((x) => x.state === "Late").length, scheduleFlags: p.flags };
}

/** The cross-checks between a system's records that show on its overview, gathered for the portfolio. */
function recordChecks(systemId: number): string[] {
  const out: string[] = [...appointmentPicture(systemId).conflicts, ...inheritanceProblems(systemId), ...privacyPicture(systemId).conflicts];
  const pps = ppsmPicture(systemId).summary.mismatched;
  if (pps) out.push(`${pps} PPSM registry entr${pps === 1 ? "y disagrees" : "ies disagree"} with the registration profile.`);
  const orphans = get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items p WHERE p.system_id = ? AND p.status IN ('Open','Ongoing') AND p.control_id IS NOT NULL AND p.control_id <> '' AND NOT EXISTS (SELECT 1 FROM system_controls sc WHERE sc.system_id = p.system_id AND sc.control_id = p.control_id AND sc.included = 1)", systemId)?.n ?? 0;
  if (orphans) out.push(`${orphans} open POA&M item${orphans === 1 ? " is" : "s are"} for ${orphans === 1 ? "a control" : "controls"} no longer selected.`);
  return out;
}

function regFields(systemId: number): Partial<PortfolioRow> {
  const { reg, cssp, conn, checks } = registrationPicture(systemId);
  if (!reg.updated_at) return { regChecks: checks };
  return {
    classification: reg.classification, nss: reg.nss, hva: reg.hva, missionCriticality: reg.mission_criticality, fisma: reg.fisma_reportable, operatedBy: reg.operated_by, cloudLevel: reg.cloud_level,
    cssp: reg.cssp_provider ? `${reg.cssp_provider} (${cssp.status})` : "", csspExpires: reg.cssp_expires, disn: reg.connection_approval ? `${reg.connection_approval} (${conn.status})` : conn.status === "None" ? "Not recorded" : "", disnExpires: reg.connection_expires, ditprId: reg.ditpr_id, inventoryId: reg.inventory_id, regChecks: checks,
  };
}
export * from "./portfolio-core";

function privacyText(systemId: number) {
  const p = privacyPicture(systemId);
  if (!p.summary.started) return { text: "No PTA", attention: true };
  if (p.det.required === null) return { text: "PTA incomplete", attention: true };
  if (p.det.required === false) return { text: "No PII (PTA on file)", attention: false };
  if (p.summary.status !== "Approved") return { text: `PIA ${p.summary.status.toLowerCase()}, not approved`, attention: true };
  if (p.summary.review === "Overdue") return { text: `PIA review overdue (due ${p.summary.nextReview})`, attention: true };
  return { text: "PIA approved", attention: false };
}

/** One posture row per system the user can see. */
/** Every visible system's row, without what turned-off modules contribute. */
export function portfolioRows(u: User): PortfolioRow[] {
  const on = enabledModules();
  return portfolioRowsAll(u).map((r) => rowForModules(r, on));
}

/** Baseline fields for each system; the baseline's selection and the revision's catalog are read once per baseline and revision, for large organizations. */
export function baselineFieldsFor() {
  const sel = new Map<string, string[] | null>(), cat = new Map<string, Set<string>>(), reqs = new Map<string, { n: number; json: string } | null>();
  const reqOf = (key: string, ids: string[] | null, known: Set<string>) => {
    if (!reqs.has(key)) { const xs = ids ? [...new Set(ids.filter((id) => known.has(id)))] : null; reqs.set(key, xs && { n: xs.length, json: JSON.stringify(xs) }); }
    return reqs.get(key)!;
  };
  return (s: System): Pick<PortfolioRow, "baseline" | "baselineName" | "baselineMissing" | "agencyFreqShort" | "agencyFreqSource"> => {
    if (!s.baseline) return { baseline: null };
    const key = s.baseline === "cnssi-cia" ? `${s.baseline}|${s.conf}|${s.integ}|${s.avail}` : `${s.baseline}|${s.control_rev}`;
    if (!sel.has(key)) { try { sel.set(key, baselineIds(s.baseline, s.control_rev, { c: s.conf, i: s.integ, a: s.avail })); } catch { sel.set(key, null); } }
    if (!cat.has(s.control_rev)) cat.set(s.control_rev, new Set(all<{ id: string }>("SELECT id FROM controls WHERE rev = ? AND withdrawn = 0", s.control_rev).map((r) => r.id)));
    // Missing (as baselineDrift counts it): the baseline's controls in the catalog that the system doesn't have at all,
    // counted in SQL against the list, which is built once per baseline and revision.
    const req = reqOf(key, sel.get(key) ?? null, cat.get(s.control_rev)!);
    const missing = req ? req.n - get<{ n: number }>("SELECT COUNT(*) AS n FROM system_controls WHERE system_id = ? AND control_id IN (SELECT value FROM json_each(?))", s.id, req.json)!.n : 0;
    const f = frequencyPlan(s.id);
    return { baseline: s.baseline, baselineName: baselineName(s.baseline), baselineMissing: missing, ...(f ? { agencyFreqSource: f.source, ...(f.tighten.length ? { agencyFreqShort: f.tighten.length } : {}) } : {}) };
  };
}

function portfolioRowsAll(u: User): PortfolioRow[] {
  return orgBatch(() => portfolioRowsBatched(u));
}

function portfolioRowsBatched(u: User): PortfolioRow[] {
  const blFields = baselineFieldsFor(), tl = remediationTimelines(), day = new Date().toISOString().slice(0, 10);
  // Scans, STIGs and inventory are read for every system at once: per system they repeat the same lookups (due dates, hosts seen).
  const scanOf = scanCounts(), stigOf = stigSummaries(), invOf = inventorySummaries();
  return visibleSystems(u).map((s) => {
    const st = systemStats(s.id), ic = interconnectPicture(s.id).summary, rv = reviewSummary(s.id), sc = scanOf(s.id), pv = privacyText(s.id);
    return {
      id: s.id, name: s.name, acronym: s.acronym, disposed: !!s.disposed_at, impact: overallImpact(s), ccp: !!s.is_ccp,
      atoStatus: s.ato_status, atoExpiration: s.ato_expiration, atoDays: daysUntil(s.ato_expiration),
      controls: st.total, implPct: st.implPct, assessPct: st.assessPct, overdueAssessments: st.overdueAssessments, assessDueSoon: st.dueSoonAssessments, assessForecast: st.assessForecast,
      poamOpen: st.poamOpen, poamLate: st.poamLate, poamHigh: st.poamHigh,
      reviewsTotal: rv.total, reviewsOverdue: rv.overdue, privacy: pv.text, privacyAttention: pv.attention,
      icActive: ic.active, icNoAgreement: ic.noAgreement + ic.expired, icRenewal: ic.expiring + ic.review,
      scanHosts: sc.hosts, scanCat1: sc.cat1, scanOverdue: sc.overdue, scanStale: sc.stale, kevOpen: sc.kev, kevOverdue: sc.kevOverdue,
      stigCat1: stigOf(s.id).cat1, unsupported: invOf(s.id).unsupported,
      ...regFields(s.id),
      ...blFields(s),
      recordChecks: recordChecks(s.id),
      ...schedFields(s.id),
      frameworks: systemStandings(s.id).map((x) => ({ label: x.t.label, state: x.standing.state, tone: x.standing.tone })),
      conditionsOverdue: conditionSummary(conditionsFor(s.id), new Date().toISOString().slice(0, 10)).overdue,
      crypto: cryptoPosture(cryptoItems(s.id), new Date().toISOString().slice(0, 10)),
      certs: (() => { const x = certPicture(s.id).summary; return { expired: x.expired, expiring: x.expiring }; })(),
      facilityProblems: facilityPicture(s.id).problems.length,
      personnel: { notCleared: systemPersonnel(s.id).bad, disabledRoles: disabledRoleHolders(s.id).length },
      ia: (() => { const x = iaPicture(s.id); return { notMet: x.summary.attention, required: x.required }; })(),
      rmf: (() => {
        const f = findingCounts(s.id), pa = poamAcceptPicture(s.id, day, tl);
        return { otsUntracked: f.untracked, regressed: f.regressed, inheritProblems: inheritPicture(s.id, day).problems.length, implLate: st.implLate, implNoDate: st.implNoDate,
          msOverdue: msPicture(s.id, day).overdue.length, ownerGaps: ownerGapCount(ownerPicture(s.id)), evidenceGaps: ctlEvidenceGapCount(s.id),
          acceptExpired: pa.expired.length, acceptNoExpiry: pa.noExpiry.length, beyond: pa.beyond.length, assessLate: assessProgressPicture(s.id, day).length };
      })(),
      directives: (() => { const xs = systemDirectives(s.id).filter((x) => x.d.status !== "Closed"); return { late: xs.filter((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged").length, notMet: xs.filter((x) => x.k.state === "Not met").length }; })(),
    };
  });
}
