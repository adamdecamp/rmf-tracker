import "server-only";
import { orgBatch } from "./org-batch";
import { assessRowsAll } from "./assess-progress";
import { progressReminder, progressSummary, type AssessRow } from "./assess-progress-core";
import { ownPoamRows, ownControlRows } from "./ownership";
import { ownerReminder, ownerSummary, type OwnRow } from "./ownership-core";
import { msRowsAll } from "./poam-ms";
import { msReminder, msSummary, type MsRow } from "./poam-ms-core";
import { findingRowsAll } from "./findings";
import { findingReminder, findingSummary, type FindingRow } from "./findings-core";
import { inheritRowsAll } from "./inherit";
import { inheritReminder, inheritSummary, type InheritRow } from "./inherit-core";
import { planReminder, planSummary, type PlanRow } from "./impl-plan-core";
import { assessDueReminder, type DueRow } from "./assess-schedule-core";
import { all, get, run, getSetting } from "./db";
import { audit } from "./auth";
import { WORKFLOWS } from "./rmf";
import type { System } from "./systems";
import { privacyPicture } from "./privacy";
import { pentestPicture } from "./pentest";
import { interconnectPicture } from "./interconnect";
import { sendMail, type SmtpConfig, type SmtpSecurity } from "./smtp";
import { allActiveReviews } from "./reviews";
import { registrationPicture } from "./registration";
import { schedulePicture } from "./schedule";
import { overdueArtifacts, stateOf as artifactState } from "./artifacts";
import { ownedPoams, poamState } from "./assign";
import { acceptanceReminders, type AcceptRow } from "./poam-accept-core";
import { policyDocs, stateOf as policyState } from "./policies";
import { integReminders, type IntegSystemInput } from "./integ-reminder-core";
import { ORG, postureReminders, dutyReminder, directivesBehindReminders, stoppedPullReminders } from "./reminder-core";
import { pkiConfig, trustStore } from "./pki";
import { unmanagedCounts } from "./inventory";
import { fwReminderInput } from "./frameworks";
import { fwReminders } from "./frameworks-core";
import { conditionsFor } from "./ato-conditions";
import { conditionReminders } from "./ato-conditions-core";
import { reciprocityFor } from "./reciprocity";
import { reciprocityReminders } from "./reciprocity-core";
import { atoReminder, reviewReminders, poamReminders, privacyReminder, pentestReminders, contingencyReminders, supplierReminders, scanReminders, stigReminders, ppsmReminders, incidentReminders, agreementReminders, csspReminder, connectionReminder, policyReminders, pkiReminders, milestoneReminders, artifactReminders, ownerReminders, approvalReminder, buildDigests, renderDigest, runDue, DEFAULT_POLICY, FREQUENCIES, type Frequency, type PoamRow, type Reminder, type RosterEntry } from "./reminder-core";
import { cryptoItems, cryptoReminders } from "./crypto";
import { certificates, certReminders, systemIsDod } from "./certs";
import { facilities, facilityReminders } from "./facility";
import { roleHolders, appointments, appointmentReminders } from "./appointments";
import { allSubs } from "./contracts";
import { sanitizationRecords, sanitizationReminders } from "./sanitize";
import { maintenanceRecords, maintenanceReminders, maintenanceRoster } from "./maintenance";
import { subReminders } from "./contracts-core";
import { directiveReminders, directiveReportReminder, closedAboveReminder, directiveManagerIds, type Directive, type DirResponse } from "./directives";
import { iaProducts, iaReminders } from "./niap";
import { fedrampOpsInput } from "./fedramp-ver";
import { fedrampReminders } from "./fedramp-ops-core";
import { accredReminders, activePrograms } from "./accred";
import { enabledModules, reminderOn, workflowOn } from "./modules";
import { contingencySummaries } from "./contingency";
import { supplierDue } from "./scrm";
import { scanAttention, SCAN_MAX_AGE_DAYS } from "./scan";
import { stigSummaries } from "./stig";
import { ppsmSummaries } from "./ppsm";
import { reportHours } from "./incidents";
import { reportStatus } from "./incident-core";
import { expectedPicture, postureViewerIds, dutyPicture, latestPostureReports, reportedDirectives, ourOpenDirectives, pullsFromHere } from "./posture-report";
import { allPersonnel, disabledPersonnel, investigationDue, personnelReminders, verificationStale } from "./personnel";
import { personTraining, trainingReminders, type Completion, type Course } from "./training-core";
import { auditReviewReminder, clampEvery, DEFAULT_EVERY_DAYS } from "./audit-review-core";
import { libEvidenceReminders } from "./lib-evidence-core";
import { applicabilityRemindersNow, reassessRows } from "./applicability";
import { assignmentReminderRows, reviewReminderRows, pastPeriodRows } from "./profile-assess";
export * from "./reminder-core";

const num = (k: string, d: number, lo: number, hi: number) => { const v = Number(getSetting(k)); return Number.isInteger(v) && v >= lo && v <= hi ? v : d; };

export function reminderSettings() {
  const f = getSetting("reminders_frequency") as Frequency;
  return {
    frequency: FREQUENCIES.includes(f) ? f : ("Off" as Frequency),
    hour: num("reminders_hour", 7, 0, 23),
    atoLeadDays: num("reminders_ato_days", DEFAULT_POLICY.atoLeadDays, 1, 730),
    poamLeadDays: num("reminders_poam_days", DEFAULT_POLICY.poamLeadDays, 0, 180),
    baseUrl: getSetting("app_base_url") ?? "",
    lastRun: getSetting("reminders_last_run") || null,
  };
}

/** SMTP settings. The password is never stored in the database; it comes from RMF_SMTP_PASSWORD. */
export function smtpConfig(): SmtpConfig {
  const sec = getSetting("smtp_security");
  return {
    host: getSetting("smtp_host") ?? "", port: num("smtp_port", 587, 1, 65535),
    security: (["starttls", "tls", "none"].includes(sec ?? "") ? sec : "starttls") as SmtpSecurity,
    from: getSetting("smtp_from") ?? "", user: getSetting("smtp_user") || undefined, pass: process.env.RMF_SMTP_PASSWORD || undefined,
    verifyTls: getSetting("smtp_verify") !== "0",
  };
}
export const smtpPasswordSet = () => !!process.env.RMF_SMTP_PASSWORD;

const today = () => new Date().toISOString().slice(0, 10);

const CONNECTOR_COLS = "id, name, enabled, last_attempt_at, last_success_at, last_error, schedule_minutes";

/** Security tool reminders: failing or stale connectors, KEV due dates, new CAT I findings, untriaged alerts, unmanaged hosts. */
function securityToolReminders(systems: { id: number; name: string }[], day: string, frequency: string): Reminder[] {
  // The digest window: findings first recorded since the previous digest would have gone out.
  const since = new Date(Date.parse(`${day}T00:00:00Z`) - (frequency === "Weekly" ? 7 : 1) * 86_400_000).toISOString();
  const out: Reminder[] = [];
  let unmanagedOf: ((id: number) => number) | null = null; // read once, on the first system with something to report
  for (const s of systems) {
    const connectors = all<IntegSystemInput["connectors"][number]>(`SELECT ${CONNECTOR_COLS} FROM integ_connectors WHERE system_id = ? AND impl != 'analyst'`, s.id);
    const findings = all<IntegSystemInput["findings"][number]>("SELECT id, type, title, severity, status, kev, due_date, created_at, first_seen, owner_id, incident_id FROM integ_findings WHERE system_id = ? AND status = 'Open'", s.id);
    if (!connectors.length && !findings.length && !get("SELECT 1 FROM integ_assets WHERE system_id = ?", s.id) && !get("SELECT 1 FROM scan_hosts WHERE system_id = ?", s.id) && !get("SELECT 1 FROM integ_findings WHERE system_id = ? AND status = 'Exception'", s.id)) continue;
    const exceptions = all<NonNullable<IntegSystemInput["exceptions"]>[number]>("SELECT id, title, exception_until, owner_id FROM integ_findings WHERE system_id = ? AND status = 'Exception'", s.id);
    out.push(...integReminders({ system_id: s.id, system: s.name, connectors, findings, unmanaged: (unmanagedOf ??= unmanagedCounts())(s.id), exceptions }, day, since));
  }
  const orgConnectors = all<IntegSystemInput["connectors"][number]>(`SELECT ${CONNECTOR_COLS} FROM integ_connectors WHERE system_id IS NULL AND impl != 'analyst'`);
  if (orgConnectors.length) out.push(...integReminders({ ...ORG, connectors: orgConnectors, findings: [], unmanaged: 0 }, day, since));
  return out;
}

/** Every reminder across systems that are not disposed. */
export function gatherReminders(day = today()): Reminder[] {
  return orgBatch(() => gatherAll(day)); // the per-system lookups read once for all systems (org-batch.ts)
}

function gatherAll(day: string): Reminder[] {
  const cfg = reminderSettings();
  const policy = { atoLeadDays: cfg.atoLeadDays, poamLeadDays: cfg.poamLeadDays };
  const systems = all<System>("SELECT * FROM systems WHERE disposed_at IS NULL ORDER BY name");
  const out: Reminder[] = [];
  const programs = activePrograms(); // read once rather than for every system
  const ptOn = enabledModules().has("pentest"); // skip the per-system reads when the module is off
  const cpOf = enabledModules().has("contingency") ? contingencySummaries(day) : null; // every system's, read once
  // A system with an active CP-4 recurring review already hears about the test from that review's own reminder.
  const cpReviewed = new Set(all<{ system_id: number }>("SELECT DISTINCT system_id FROM recurring_reviews WHERE active = 1 AND control_id = 'cp-4'").map((r) => r.system_id));
  const scanOf = enabledModules().has("scans") ? scanAttention() : null; // every system's, from two grouped queries
  const stigOf = enabledModules().has("stigs") ? stigSummaries() : null; // every system's, from one query
  const ppsmOf = enabledModules().has("ppsm") ? ppsmSummaries() : null; // every system's, from three queries
  // Open incidents with an external report still to make, for every system in one query.
  const incBy = new Map<number, Parameters<typeof incidentReminders>[1]>();
  if (enabledModules().has("incidents")) {
    const hours = reportHours(), now = Date.now();
    for (const i of all<{ id: number; system_id: number; title: string; category: number; pii: number; stage: string; detected_at: string; reported_at: string | null }>(
      "SELECT id, system_id, title, category, pii, stage, detected_at, reported_at FROM incidents WHERE stage <> 'Closed' AND reported_at IS NULL ORDER BY detected_at")) {
      const xs = incBy.get(i.system_id) ?? []; xs.push({ ...i, report: reportStatus(i, hours, now) }); incBy.set(i.system_id, xs);
    }
  }
  // High and Moderate suppliers, for every system in one query, when the supply chain module is on. A system with an active
  // SR-6 recurring review already hears about supplier reviews from that review's own reminder.
  const supBy = new Map<number, { name: string; criticality: string; due: string | null }[]>();
  if (enabledModules().has("supply")) {
    const srReviewed = new Set(all<{ system_id: number }>("SELECT DISTINCT system_id FROM recurring_reviews WHERE active = 1 AND control_id = 'sr-6'").map((r) => r.system_id));
    for (const x of all<{ system_id: number; name: string; criticality: string; last_assessed: string | null }>("SELECT system_id, name, criticality, last_assessed FROM suppliers WHERE criticality <> 'Low' ORDER BY name")) {
      if (srReviewed.has(x.system_id)) continue;
      const xs = supBy.get(x.system_id) ?? []; xs.push({ name: x.name, criticality: x.criticality, due: supplierDue(x) }); supBy.set(x.system_id, xs);
    }
  }
  // Selected controls overdue or due within 30 days, for every system in one query (the digest preview runs this on the Settings page).
  const dueRows = new Map<number, (DueRow & { label: string })[]>();
  for (const r of all<DueRow & { system_id: number; label: string }>(
    `SELECT sc.system_id, sc.control_id, sc.included, sc.last_assessed, sc.assess_frequency_days, c.label FROM system_controls sc JOIN controls c ON c.id = sc.control_id
     WHERE sc.included = 1 AND sc.last_assessed IS NOT NULL AND date(sc.last_assessed, '+' || sc.assess_frequency_days || ' days') <= date(?, '+30 days')
     ORDER BY c.family_id, c.sort_id`, day)) { const xs = dueRows.get(r.system_id) ?? []; xs.push(r); dueRows.set(r.system_id, xs); }
  // Own controls not yet implemented that are past their planned date or due within 30 days, for every system in one query.
  const planBy = new Map<number, PlanRow[]>();
  for (const r of all<PlanRow & { system_id: number }>(
    `SELECT sc.system_id, c.label, sc.included, sc.control_type, sc.impl_status, sc.planned_date FROM system_controls sc JOIN controls c ON c.id = sc.control_id
     WHERE sc.included = 1 AND sc.control_type <> 'Common' AND sc.impl_status IN ('Planned','Partially Implemented','Not Implemented') AND sc.planned_date IS NOT NULL AND substr(sc.planned_date, 1, 10) <= date(?, '+30 days')
     ORDER BY c.family_id, c.sort_id`, day)) { const xs = planBy.get(r.system_id) ?? []; xs.push(r); planBy.set(r.system_id, xs); }
  // Assessments behind plan, for every system in two queries.
  const asBy = new Map<number, AssessRow[]>();
  for (const r of assessRowsAll()) { const xs = asBy.get(r.system_id) ?? []; xs.push(r); asBy.set(r.system_id, xs); }
  // Work needing a new owner, for every system in two queries.
  const group = (rows: (OwnRow & { system_id: number })[]) => { const m = new Map<number, OwnRow[]>(); for (const r of rows) { const xs = m.get(r.system_id) ?? []; xs.push(r); m.set(r.system_id, xs); } return m; };
  const ownP = group(ownPoamRows()), ownC = group(ownControlRows());
  // Overdue POA&M milestones, for every system in one query.
  const msBy = new Map<number, MsRow[]>();
  for (const r of msRowsAll()) { const xs = msBy.get(r.system_id) ?? []; xs.push(r); msBy.set(r.system_id, xs); }
  // Findings off the POA&M, for every system in one query.
  const finBy = new Map<number, FindingRow[]>();
  for (const r of findingRowsAll()) { const xs = finBy.get(r.system_id) ?? []; xs.push(r); finBy.set(r.system_id, xs); }
  // Inherited controls with a problem at their provider, for every system in one query.
  const inhBy = new Map<number, InheritRow[]>();
  for (const r of inheritRowsAll()) { const xs = inhBy.get(r.system_id) ?? []; xs.push(r); inhBy.set(r.system_id, xs); }
  for (const s of systems) {
    const a = atoReminder(s, day, policy);
    if (a) out.push(a);
    const pp = privacyPicture(s.id);
    const pr = privacyReminder(s, { ...pp.summary, required: pp.det.required });
    if (pr) out.push(pr);
    if (ptOn) out.push(...pentestReminders(s, pentestPicture(s.id, day)));
    if (cpOf && !cpReviewed.has(s.id)) out.push(...contingencyReminders(s, cpOf(s.id)));
    const sup = supBy.get(s.id);
    if (sup) out.push(...supplierReminders(s, sup, day));
    if (scanOf) out.push(...scanReminders(s, scanOf(s.id), SCAN_MAX_AGE_DAYS));
    if (stigOf) out.push(...stigReminders(s, stigOf(s.id)));
    if (ppsmOf) out.push(...ppsmReminders(s, ppsmOf(s.id)));
    const inc = incBy.get(s.id);
    if (inc) out.push(...incidentReminders(s, inc));
    const ic = interconnectPicture(s.id);
    const rg = registrationPicture(s.id);
    const cr = csspReminder({ system_id: s.id, system: s.name, provider: rg.reg.cssp_provider, status: rg.cssp.status, expires: rg.reg.cssp_expires });
    if (cr) out.push(cr);
    const cn = connectionReminder({ system_id: s.id, system: s.name, approval: rg.reg.connection_approval, status: rg.conn.status, expires: rg.reg.connection_expires });
    if (cn) out.push(cn);
    const ad = assessDueReminder(s, dueRows.get(s.id) ?? [], day);
    if (ad) out.push(ad);
    const pl = planReminder(s, planSummary(planBy.get(s.id) ?? [], day));
    if (pl) out.push(pl);
    const ih = inheritReminder(s, inheritSummary(inhBy.get(s.id) ?? [], day).problems);
    if (ih) out.push(ih);
    const fr = findingReminder(s, findingSummary(finBy.get(s.id) ?? [], []));
    if (fr) out.push(fr);
    const mr = msReminder(s, msSummary(msBy.get(s.id) ?? [], day));
    if (mr) out.push(mr);
    const or = ownerReminder(s, ownerSummary(ownP.get(s.id) ?? [], ownC.get(s.id) ?? []));
    if (or) out.push(or);
    const ar = progressReminder(s, progressSummary(asBy.get(s.id) ?? [], day));
    if (ar) out.push(ar);
    out.push(...artifactReminders(overdueArtifacts(s.id).map((a) => ({ system_id: s.id, system: s.name, title: a.title, category: a.category, expires_at: a.expires_at, state: artifactState(a, day) }))));
    const sch = schedulePicture(s.id);
    out.push(...milestoneReminders(sch.ms.map((m) => ({ system_id: s.id, system: s.name, title: m.title, planned: m.planned, state: sch.states.get(m.id)!.state }))));
    out.push(...conditionReminders(s, conditionsFor(s.id), day));
    out.push(...reciprocityReminders(s, reciprocityFor(s.id), day));
    out.push(...cryptoReminders(s, cryptoItems(s.id), day));
    out.push(...certReminders(s, certificates(s.id), day, systemIsDod(s.id)));
    out.push(...facilityReminders(s, facilities(s.id), day));
    out.push(...appointmentReminders(s, roleHolders(s.id), appointments(s.id), day));
    out.push(...sanitizationReminders(s, sanitizationRecords(s.id), day));
    out.push(...maintenanceReminders(s, maintenanceRecords(s.id), day, maintenanceRoster(s.id)));
    out.push(...iaReminders(s, iaProducts(s.id), day));
    const fo = fedrampOpsInput(s.id, s.name);
    if (fo) out.push(...fedrampReminders(fo, day));
    out.push(...accredReminders(s.id, s.name, day, programs));
    const fw = fwReminderInput(s.id, s.name);
    if (fw) out.push(...fwReminders(fw, day));
    out.push(...agreementReminders(ic.list.filter((c) => c.status === "Active").map((c) => { const k = ic.check.get(c.id)!; return { system_id: s.id, system: s.name, name: c.name, state: k.state, due: k.due, expiration: c.expiration_date }; })));
  }
  const live = new Set(systems.map((s) => s.id));
  const dirManagers = directiveManagerIds();
  for (const d of all<Directive>("SELECT * FROM directives WHERE status = 'Open'")) {
    const above = closedAboveReminder(d, dirManagers, day);
    if (above) out.push(above);
    const rs = all<DirResponse & { system: string }>("SELECT r.*, s.name AS system FROM directive_systems r JOIN systems s ON s.id = r.system_id WHERE r.directive_id = ? AND s.disposed_at IS NULL", d.id);
    out.push(...directiveReminders(d, rs, day));
    const rep = directiveReportReminder(d, day);
    if (rep) out.push(rep);
  }
  out.push(...securityToolReminders(systems, day, cfg.frequency));
  out.push(...reviewReminders(allActiveReviews(), day));
  out.push(...ownerReminders(ownedPoams().filter((p) => live.has(p.system_id)).map((p) => ({ ...p, state: poamState(p, day) }))));
  out.push(...policyReminders(policyDocs().map((d) => ({ ...d, ...policyState(d) }))));
  const pk = pkiConfig();
  out.push(...pkiReminders({ enabled: pk.enabled, revocationRequired: pk.revocation === "require",
    cas: trustStore().cas.map((c) => ({ cn: c.cn, validTo: c.validTo, crlNextUpdate: c.crl?.nextUpdate ? c.crl.nextUpdate.toISOString() : null })) }));
  out.push(...subReminders(allSubs(day)));
  out.push(...libEvidenceReminders(all<Parameters<typeof libEvidenceReminders>[0][number]>(`SELECT e.id, e.control_id, c.ref control_ref, c.owner_id, e.kind, e.title, e.system_id, s.name system, e.valid_until, e.review
    FROM lib_evidence e JOIN lib_controls c ON c.id = e.control_id LEFT JOIN systems s ON s.id = e.system_id WHERE c.status = 'Active' AND (e.system_id IS NULL OR s.disposed_at IS NULL)`), day));
  out.push(...applicabilityRemindersNow(day));
  out.push(...reassessRows(day).map((r) => ({ system_id: r.system_id ?? 0, system: r.system, kind: "Assessment" as const, urgency: r.state === "Due soon" ? "Due soon" as const : "Overdue" as const,
    due: r.due, roles: r.system_id ? ["ISSM", "SCA"] : ["ADMIN"], path: `/frameworks/profiles/posture?family=${encodeURIComponent(r.family)}`,
    title: r.state === "Never assessed" ? `${r.title} applies (reassess every ${r.months} months, decided for ${r.from}) and has no completed assessment.` : `${r.title} reassessment ${r.state === "Overdue" ? "was due" : "is due"} ${r.due} (every ${r.months} months, decided for ${r.from}).` })));
  out.push(...assignmentReminderRows().map((r) => ({ system_id: r.system_id ?? 0, system: r.system ?? "Organization", kind: "Assessment" as const, urgency: r.state === "Late" ? "Overdue" as const : "Due soon" as const,
    due: r.due_date, roles: [] as string[], users: [r.owner_id], path: `/frameworks/profiles/assessments/${r.assessment_id}?show=Assigned+to+me`,
    title: `${r.assessment}: requirement ${r.req_ref} ${r.state === "Late" ? "was due" : "is due"} ${r.due_date} and isn't assessed yet.` })));
  out.push(...pastPeriodRows(day).map((r) => ({ system_id: r.system_id ?? 0, system: r.system ?? "Organization", kind: "Assessment" as const, urgency: "Overdue" as const, due: r.period_end,
    roles: r.system_id ? ["ISSM", "SCA"] : ["ADMIN"], path: `/frameworks/profiles/assessments/${r.id}`,
    title: `${r.name} is still ${r.status.toLowerCase()}: its assessment period ended ${r.period_end}. Submit it, or correct the period.` })));
  for (const r of reviewReminderRows(day)) {
    const item = (system_id: number, users: number[]) => ({ system_id, system: r.system ?? "Organization", kind: "Assessment" as const, urgency: r.urgency,
      due: r.submitted_at?.slice(0, 10) ?? null, roles: [] as string[], users, path: `/frameworks/profiles/assessments/${r.id}`,
      title: `${r.name} has waited ${r.days} days for a second person to approve or return it.` });
    const onSystem = r.system_id ? r.users.filter((id) => !r.admins.includes(id)) : [];
    if (onSystem.length) out.push(item(r.system_id!, onSystem));
    const atOrg = r.system_id ? r.admins : r.users;
    if (atOrg.length) out.push(item(0, atOrg));
  }
  { const ps = allPersonnel();
    out.push(...personnelReminders({
      notCleared: ps.filter((p) => p.highest && p.check.tone === "bad").length,
      investigationsDue: ps.filter((p) => { const d = p.rec ? investigationDue(p.rec) : null; return !!d && d <= day; }).length,
      leavers: disabledPersonnel().length,
      staleVerifications: ps.filter((p) => p.highest && verificationStale(p.rec, day)).length,
    })); }
  { // Required training (AT-2, AT-3): each person's own due courses, and the counts for administrators.
    const courses = all<Course>("SELECT id, name, kind, months_valid, audience, description, active FROM training_courses WHERE active = 1");
    if (courses.length) {
      const done = new Map<number, Completion[]>();
      for (const c of all<Completion>("SELECT id, user_id, course_id, completed_on, expires_on, reference FROM training_records")) done.set(c.user_id, [...(done.get(c.user_id) ?? []), c]);
      const ps = all<{ id: number; is_admin: number; roles: string | null }>(
        "SELECT u.id, u.is_admin, (SELECT string_agg(role, ',') FROM (SELECT DISTINCT e.role FROM effective_roles e WHERE e.user_id = u.id AND e.role <> 'VIEW')) AS roles FROM users u WHERE u.active = 1 AND u.external_org IS NULL");
      out.push(...trainingReminders(ps.map((p) => ({ id: p.id, items: personTraining({ id: p.id, is_admin: p.is_admin, roles: p.roles ? p.roles.split(",") : [] }, courses, done.get(p.id) ?? [], day) })), ps.filter((p) => p.is_admin).map((p) => p.id)));
    }
  }
  { // Audit record review (AU-6): administrators, when a review is overdue and entries are waiting.
    const r = get<{ at: string | null; pending: number; admins: string | null }>(
      "SELECT (SELECT reviewed_at FROM audit_reviews ORDER BY to_id DESC, id DESC LIMIT 1) AS at, (SELECT count(*) FROM audit_log WHERE id > coalesce((SELECT max(to_id) FROM audit_reviews), 0)) AS pending, (SELECT string_agg(id, ',') FROM users WHERE is_admin = 1 AND active = 1) AS admins");
    const rem = r && auditReviewReminder(r.at, clampEvery(getSetting("audit_review_days") ?? DEFAULT_EVERY_DAYS), r.pending, r.admins ? r.admins.split(",").map(Number) : [], day);
    if (rem) out.push(rem);
  }
  out.push(...acceptanceReminders(all<AcceptRow>("SELECT p.id, p.system_id, s.name AS system, p.weakness, p.severity, p.status, p.acceptance_expires FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE s.disposed_at IS NULL AND p.status = 'Risk Accepted' AND p.acceptance_expires IS NOT NULL AND p.acceptance_expires <= date(?, '+30 days') ORDER BY p.acceptance_expires", day), day));
  out.push(...poamReminders(all<PoamRow>("SELECT p.id, p.system_id, s.name AS system, p.weakness, p.control_id, p.severity, p.status, p.scheduled_completion FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE s.disposed_at IS NULL AND p.status IN ('Open','Ongoing') ORDER BY p.scheduled_completion"), day, policy));
  for (const w of all<{ system_id: number; system: string; kind: string; stage: number; submitted_at: string }>("SELECT w.system_id, s.name AS system, w.kind, w.stage, w.submitted_at FROM workflows w JOIN systems s ON s.id = w.system_id WHERE w.status = 'In Review'")) {
    const def = WORKFLOWS[w.kind], role = def?.stages[w.stage];
    if (role && live.has(w.system_id) && workflowOn(w.kind)) out.push(approvalReminder({ system_id: w.system_id, system: w.system, name: def.name, role, submitted_at: w.submitted_at }, day));
  }
  { const exp = expectedPicture(day).rows, viewers = new Set(postureViewerIds());
    const to = all<{ id: number; is_admin: number }>("SELECT id, is_admin FROM users WHERE active = 1").filter((x) => x.is_admin || viewers.has(x.id)).map((x) => x.id);
    out.push(...postureReminders(exp.map((r) => ({ organization: r.expected.organization, unit: r.expected.unit, every_days: r.expected.every_days, state: r.state, due: r.due, last: r.last?.as_of.slice(0, 10) ?? null })), to));
    const BEHIND = ["Not met", "Overdue", "Not acknowledged", "Not recorded"];
    out.push(...directivesBehindReminders(reportedDirectives(latestPostureReports().map((o) => o.latest), ourOpenDirectives()).directives.map((x) => ({
      number: x.number, title: x.title, comply_due: x.comply_due,
      behind: x.orgs.filter((o) => BEHIND.includes(o.st.state)).map((o) => ({ who: `${o.organization}${o.unit ? ` (${o.unit})` : ""}`, state: o.st.state })),
    })), to)); }
  { const admins = all<{ id: number }>("SELECT id FROM users WHERE active = 1 AND is_admin = 1").map((x) => x.id);
    const d = dutyPicture(day);
    if (d) out.push(...dutyReminder(d.duty, d, admins));
    out.push(...stoppedPullReminders(pullsFromHere(), admins)); }
  // Turned-off modules send no reminders.
  const on = enabledModules();
  return out.filter((r) => reminderOn(r.kind, on));
}

/** Active users with an email address who have not opted out, and their system roles. */
export const reminderRoster = () => all<RosterEntry>(
  `SELECT u.id AS user_id, u.email, u.display_name AS name, r.system_id, r.role FROM users u JOIN (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r ON r.user_id = u.id
   WHERE u.active = 1 AND u.email_reminders = 1 AND u.email IS NOT NULL AND TRIM(u.email) <> ''
   UNION ALL SELECT id, email, display_name, 0, 'ADMIN' FROM users WHERE is_admin = 1 AND active = 1 AND email_reminders = 1 AND email IS NOT NULL AND TRIM(email) <> ''
   UNION ALL SELECT id, email, display_name, 0, 'NAMED' FROM users WHERE is_admin = 0 AND active = 1 AND email_reminders = 1 AND email IS NOT NULL AND TRIM(email) <> ''`);

export function previewDigests() {
  return buildDigests(gatherReminders(), reminderRoster());
}

const banner = () => getSetting("classification_banner") || undefined;

export async function runReminders(trigger: "Scheduled" | "Manual", actor?: Parameters<typeof audit>[0]) {
  const smtp = smtpConfig();
  if (!smtp.host || !smtp.from) throw new Error("Set the SMTP server and From address first.");
  const digests = previewDigests();
  const day = today(), org = getSetting("org_name") ?? "Organization", baseUrl = reminderSettings().baseUrl;
  let sent = 0, failed = 0;
  for (const d of digests) {
    const m = renderDigest(d, { org, baseUrl, today: day, banner: banner() });
    try {
      await sendMail(smtp, { to: [d.email], subject: m.subject, text: m.text });
      run("INSERT INTO reminder_log(trigger, user_id, email, items, status) VALUES (?,?,?,?, 'Sent')", trigger, d.user_id, d.email, d.items.length);
      sent++;
    } catch (e) {
      run("INSERT INTO reminder_log(trigger, user_id, email, items, status, error) VALUES (?,?,?,?, 'Failed', ?)", trigger, d.user_id, d.email, d.items.length, (e instanceof Error ? e.message : String(e)).slice(0, 500));
      failed++;
    }
  }
  if (!digests.length) run("INSERT INTO reminder_log(trigger, items, status) VALUES (?, 0, 'Nothing due')", trigger);
  audit(actor ?? null, `Sent reminder emails (${trigger.toLowerCase()})`, { details: { sent, failed, users: digests.length } });
  return { sent, failed, users: digests.length };
}

export async function sendTestEmail(to: string) {
  const org = getSetting("org_name") ?? "Organization";
  const b = banner();
  await sendMail(smtpConfig(), { to: [to], subject: `${b ? `${b} // ` : ""}RAMP test email`, text: `${b ? `${b}\n\n` : ""}This is a test from the ${org} RAMP. Reminder email is working.\n${b ? `\n${b}` : ""}` });
}

export const reminderLog = (limit = 25) => all<{ id: number; run_at: string; trigger: string; email: string | null; items: number; status: string; error: string | null }>("SELECT * FROM reminder_log ORDER BY id DESC LIMIT ?", limit);

/* ---------- scheduler ---------- */

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function tick() {
  try {
    const cfg = reminderSettings();
    const now = new Date();
    if (!runDue(cfg.frequency, cfg.hour, now, cfg.lastRun)) return;
    const day = localDay(now);
    // Claim today's run atomically, so two server processes cannot both send.
    run("INSERT INTO settings(key, value) VALUES ('reminders_last_run', '') ON CONFLICT DO NOTHING");
    const claimed = run("UPDATE settings SET value = ? WHERE key = 'reminders_last_run' AND value <> ?", day, day);
    if (!Number(claimed.changes)) return;
    await runReminders("Scheduled");
  } catch (e) {
    console.error("[reminders]", e instanceof Error ? e.message : e);
  }
}

type G = typeof globalThis & { __rmfReminderTimer?: NodeJS.Timeout };
/** Start the background check once per server process. Called on page render; cheap after the first call. */
export function ensureReminderScheduler() {
  const g = globalThis as G;
  if (g.__rmfReminderTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfReminderTimer = setInterval(() => void tick(), 10 * 60_000);
  g.__rmfReminderTimer.unref?.();
  setTimeout(() => void tick(), 30_000).unref?.();
}

