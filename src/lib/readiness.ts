import "server-only";
import { ctlEvidencePicture } from "./ctl-evidence";
import { evidenceLines } from "./ctl-evidence-core";
import { findingPicture } from "./findings";
import { inheritPicture } from "./inherit";
import { inheritLines } from "./inherit-core";
import { implPlanPicture } from "./impl-plan";
import { poamAcceptPicture } from "./poam-accept";
import { all, get, getSetting, setSetting } from "./db";
import { audit, type User } from "./auth";
import { getSystem, systemControls, systemStats, effImpl, effAssess, baselineCheck } from "./systems";
import { frequencyPlan } from "./agency-frequency";
import { privacyPicture } from "./privacy";
import { interconnectPicture } from "./interconnect";
import { gaps as contingencyGaps } from "./contingency";
import { inventoryPicture } from "./inventory";
import { scanSummary } from "./scan";
import { stigSummary } from "./stig";
import { registrationPicture, isDod } from "./registration";
import { reviewSummary } from "./reviews";
import { artifactPicture } from "./artifacts";
import { appointmentPicture } from "./appointments";
import { cryptoItems, isValidated } from "./crypto";
import { checks, summary, type Facts } from "./readiness-core";
import { systemDirectives } from "./directives";
import { iaPicture } from "./niap";
import { inheritedProviders, providerProblems } from "./crm";
import { systemPersonnel, eligibilityNeeded } from "./personnel";
import { facilityPicture } from "./facility";
import { certPicture } from "./certs";
import { fr26, frRelevant, frResponses } from "./fedramp26";
import { frVulns, frVulnCandidates } from "./fedramp-ver";
import { ocrPicture } from "./fedramp-ocr";
import { cpoFor } from "./fedramp-cpo";
import { scnOutstanding } from "./changes";
import { frRules, frStanding, frResponseMap } from "./fedramp26-core";
export * from "./readiness-core";

const approved = (systemId: number, kind: string) => !!get("SELECT 1 AS x FROM workflows WHERE system_id = ? AND kind = ? AND status = 'Approved'", systemId, kind);

export function facts(systemId: number): Facts {
  const s = getSystem(systemId)!;
  const rows = systemControls(systemId).filter((r) => r.included);
  const st = systemStats(systemId);
  const poam = get<{ nodate: number; noms: number }>(`SELECT SUM(scheduled_completion IS NULL) AS nodate,
    SUM(NOT EXISTS (SELECT 1 FROM poam_milestones m WHERE m.poam_id = p.id)) AS noms FROM poam_items p WHERE p.system_id = ? AND p.status IN ('Open','Ongoing')`, systemId)!;
  const pv = privacyPicture(systemId), ic = interconnectPicture(systemId).summary, inv = inventoryPicture(systemId).summary, sc = scanSummary(systemId);
  const reg = registrationPicture(systemId);
  return {
    registered: !!s.registered_at, categorizationApproved: s.categorization_status === "approved", controls: rows.length,
    statementsMissing: rows.filter((r) => r.control_type !== "Common" && !r.impl_statement.trim() && effImpl(r) !== "Not Applicable").map((r) => r.label),
    statementsCopied: rows.filter((r) => r.copied_from).map((r) => r.label),
    notImplemented: rows.filter((r) => ["Planned", "Partially Implemented", "Not Implemented"].includes(effImpl(r))).length,
    sspApproved: approved(systemId, "ssp"), conmonStrategy: !!s.conmon_strategy.trim(), sapApproved: approved(systemId, "sap"),
    assessmentsComplete: get<{ n: number }>("SELECT COUNT(*) AS n FROM assessments WHERE system_id = ? AND status = 'Complete'", systemId)!.n,
    notAssessed: st.notAssessed,
    otsWithoutPoam: findingPicture(systemId).untracked.map((x) => x.state === "POA&M closed" ? `${x.label} (item closed)` : x.label),
    poamNoDate: poam.nodate ?? 0, poamNoMilestones: poam.noms ?? 0, poamLate: st.poamLate,
    poamRisk: (({ expired, noExpiry, beyond }) => ({ expired, noExpiry, beyond }))(poamAcceptPicture(systemId)),
    implPlan: (({ late, noDate }) => ({ late, noDate }))(implPlanPicture(systemId)),
    evidence: (() => { const e = ctlEvidencePicture(systemId); return { satisfied: e.satisfied, lines: evidenceLines(e) }; })(),
    inherit: (({ inherited, problems }) => ({ inherited, problems: inheritLines(problems) }))(inheritPicture(systemId)),
    risks: get<{ n: number }>("SELECT COUNT(*) AS n FROM risk_assessments WHERE system_id = ?", systemId)!.n,
    privacy: { started: pv.summary.started, required: pv.det.required, piaApproved: pv.summary.status === "Approved" },
    interconnections: { active: ic.active, withoutAgreement: ic.noAgreement + ic.expired },
    contingencyGaps: contingencyGaps(systemId).length, components: inv.hw + inv.sw + inv.other, unsupported: inv.unsupported,
    scanHosts: sc.hosts, staleHosts: sc.stale, stigChecklists: stigSummary(systemId).checklists,
    registrationConflicts: reg.checks.filter((c) => c.level === "red").length, reviewsOverdue: reviewSummary(systemId).overdue,
    artifactsOverdue: artifactPicture(systemId).overdue,
    appointments: (() => { const c = appointmentPicture(systemId).check; return { required: c.required, missing: c.missing, ended: c.ended }; })(),
    ia: (() => { const x = iaPicture(systemId); return { total: x.list.length, failing: x.list.filter((p) => !x.check.get(p.component_id)!.ok).map((p) => p.name), required: x.required }; })(),
    directives: (() => {
      const xs = systemDirectives(systemId).filter((x) => x.d.status !== "Closed");
      return { open: xs.length, late: xs.filter((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged").map((x) => x.d.number), notMet: xs.filter((x) => x.k.state === "Not met").map((x) => x.d.number) };
    })(),
    agencyFrequency: (() => { const p = frequencyPlan(systemId); return p ? { source: p.source, short: p.tighten.map((c) => c.control_id.toUpperCase()) } : undefined; })(),
    baselineDrift: (() => { const b = baselineCheck(systemId); return b ? { baseline: b.baseline, missing: b.missing.map((x) => x.label), extra: b.extra.length, error: b.error } : undefined; })(),
    fedramp2026: (() => {
      const rel = frRelevant(systemId);
      if (!rel.profile) return undefined;
      const st = frStanding(frRules(fr26(), rel.profile), null, frResponseMap(frResponses(systemId)));
      return { rules: st.rules, mustUnrecorded: st.mustUnrecorded, notAccepted: st.mustNotFollowed.filter((m) => !m.accepted).map((m) => m.id) };
    })(),
    fedrampOps: (() => {
      if (!frRelevant(systemId).profile) return undefined;
      const vs = frVulns(systemId), ocr = ocrPicture(systemId);
      return { vulnsOverdue: vs.filter(({ st }) => st.overdue && !st.mustAccept).map(({ v }) => `VULN-${v.id}`), mustAccept: vs.filter(({ st }) => st.mustAccept).map(({ v }) => `VULN-${v.id}`),
        withoutRecord: frVulnCandidates(systemId).length, scnOverdue: scnOutstanding(systemId).filter((o) => o.n.state === "Overdue").map((o) => `change #${o.change.id} ${o.n.rule}`),
        ocrDue: ocr.due, ocrOverdue: ocr.overdue, ocrNone: !ocr.last, cpoGaps: cpoFor(systemId).gaps };
    })(),
    infoTypes: (() => {
      const t = all<{ code: string; name: string; retired: number; adjusted: number; justification: string }>(
        "SELECT t.code, t.name, t.retired, (s.conf <> t.conf OR s.integ <> t.integ OR s.avail <> t.avail) AS adjusted, s.justification FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ?", systemId);
      return { total: t.length, retired: t.filter((x) => x.retired).map((x) => `${x.code} ${x.name}`), unjustified: t.filter((x) => x.adjusted && !x.justification.trim()).map((x) => `${x.code} ${x.name}`) };
    })(),
    crypto: (() => { const used = cryptoItems(systemId).filter((c) => c.status === "In use"); return { inUse: used.length, failing: used.filter((c) => (!isValidated(c.validation) && c.validation !== "NSA-approved") || (isValidated(c.validation) && c.cert_status === "Revoked")).map((c) => c.name) }; })(),
    dod: isDod(reg.reg), csspCurrent: reg.cssp.status === "Current" || reg.cssp.status === "Expiring",
    certificates: (() => { const p = certPicture(systemId); return { inUse: p.summary.inUse, expired: p.rows.filter(({ k }) => k.state === "Expired").map(({ c }) => c.name) }; })(),
    facilities: (() => { const p = facilityPicture(systemId); return { classified: !!eligibilityNeeded(p.classification), problems: p.problems }; })(),
    personnel: (() => { const p = systemPersonnel(systemId); return { classified: !!eligibilityNeeded(p.classification), holders: p.rows.length, notCleared: p.bad }; })(),
    inheritance: (() => { const ps = inheritedProviders(systemId); return { providers: ps.length, problems: providerProblems(ps, new Date().toISOString().slice(0, 10)) }; })(),
    assessorsNotIndependent: (() => {
      const hs = appointmentPicture(systemId).holders, owners = new Set(hs.filter((h) => ["SO", "ISSM", "ISSO"].includes(h.role)).map((h) => h.user_id));
      return [...new Set(hs.filter((h) => h.role === "SCA" && owners.has(h.user_id)).map((h) => h.name))];
    })(),
  };
}

/** `extra` adds facts read asynchronously by the caller (statement quality). */
export function readiness(systemId: number, extra: Partial<Facts> = {}) {
  const cs = checks({ ...facts(systemId), ...extra });
  return { checks: cs, ...summary(cs) };
}

/** When on, the authorization package can't be submitted while a required check fails. */
export const readinessGateOn = () => getSetting("readiness_gate") === "1";
export function setReadinessGate(u: User, on: boolean) {
  if (!u.is_admin) throw new Error("Only an administrator can change this.");
  setSetting("readiness_gate", on ? "1" : "0");
  audit(u, on ? "Required package readiness before submission" : "Stopped requiring package readiness before submission");
}
