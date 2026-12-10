// The organization-wide pages read each per-system lookup once for all systems (src/lib/org-batch.ts): every lookup
// must answer the same inside a batch as outside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system, unit, role, unitRole } from "./fixtures.ts";

test("per-system lookups answer the same inside orgBatch as outside it", async () => {
  const { orgBatch } = await import("../../src/lib/org-batch.ts");
  const { roleHolders, appointments, appointmentPicture } = await import("../../src/lib/appointments.ts");
  const { systemPersonnel, disabledRoleHolders } = await import("../../src/lib/personnel.ts");
  const { ownerPicture } = await import("../../src/lib/ownership.ts");
  const { privacyRecord, privacyPicture } = await import("../../src/lib/privacy.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { registrationPicture } = await import("../../src/lib/registration.ts");
  const { interconnections } = await import("../../src/lib/interconnect.ts");
  const { systemDirectives, saveDirective, assignSystems } = await import("../../src/lib/directives.ts");
  const { certificates } = await import("../../src/lib/certs.ts");
  const { cryptoItems } = await import("../../src/lib/crypto.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { postureStats } = await import("../../src/lib/systems.ts");
  const { maintenanceRecords } = await import("../../src/lib/maintenance.ts");
  const { changesFor, changePicture } = await import("../../src/lib/changes.ts");
  const { risksFor } = await import("../../src/lib/risks.ts");
  const { facilities } = await import("../../src/lib/facility.ts");
  const { checklists } = await import("../../src/lib/stig.ts");
  const { components, seenHosts } = await import("../../src/lib/inventory.ts");
  const { incidentsFor } = await import("../../src/lib/incidents.ts");
  const { iaProducts } = await import("../../src/lib/niap.ts");
  const { pentestsFor } = await import("../../src/lib/pentest.ts");
  const { conditionsFor } = await import("../../src/lib/ato-conditions.ts");
  const { sboms, suppliers, sbomVulns } = await import("../../src/lib/scrm.ts");
  const { poamAcceptPicture } = await import("../../src/lib/poam-accept.ts");
  const { facts, itemStates } = await import("../../src/lib/accred.ts");
  const { lastWorkflow } = await import("../../src/lib/systems.ts");
  const { requiredFrameworks, systemStandings } = await import("../../src/lib/frameworks.ts");
  const { auditEvidence } = await import("../../src/lib/audit-status.ts");
  const { ppsEntries } = await import("../../src/lib/ppsm.ts");
  const { inheritedProviders } = await import("../../src/lib/crm.ts");
  const { inheritPicture } = await import("../../src/lib/inherit.ts");
  const { msPicture } = await import("../../src/lib/poam-ms.ts");
  const { resultRows, findingCounts } = await import("../../src/lib/findings.ts");
  const { systemStats } = await import("../../src/lib/systems.ts");
  const { systemFacts } = await import("../../src/lib/metrics.ts");
  const { reviews, reviewEvents } = await import("../../src/lib/reviews.ts");
  const { maintenanceRoster } = await import("../../src/lib/maintenance.ts");
  const { providerMarketplace } = await import("../../src/lib/fedramp-mkt.ts");
  const { incidentPicture } = await import("../../src/lib/incidents.ts");
  const { scanHosts } = await import("../../src/lib/scan.ts");
  const { profile } = await import("../../src/lib/contingency.ts");
  const { systemFindings } = await import("../../src/lib/pentest.ts");
  const { schedulePicture } = await import("../../src/lib/schedule.ts");
  const { artifactsFor } = await import("../../src/lib/artifacts.ts");
  const { sanitizationRecords } = await import("../../src/lib/sanitize.ts");
  const { fwReminderInput } = await import("../../src/lib/frameworks.ts");
  const { reciprocityFor } = await import("../../src/lib/reciprocity.ts");

  const admin = user({ admin: true }), isso = user(), ao = user(), gone = user();
  const u1 = unit("TEST batch unit");
  const a = system("TEST batch A", u1), b = system("TEST batch B", u1), c = system("TEST batch C");
  role(isso, a, "ISSO"); role(ao, a, "AO"); role(isso, b, "ISSM"); role(gone, b, "SO"); unitRole(ao, u1, "AODR");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on) VALUES (?,?,?,?)", a, isso.id, "ISSO", "2026-01-02");
  run("INSERT INTO personnel_security(user_id) VALUES (?)", isso.id);
  run("INSERT INTO registrations(system_id, classification) VALUES (?, 'Secret')", a);
  run("INSERT INTO privacy_assessments(system_id) VALUES (?)", b);
  run("INSERT INTO interconnections(system_id, name, partner_system_id) VALUES (?, 'TEST link B', ?)", a, b);
  run("INSERT INTO interconnections(system_id, name) VALUES (?, 'TEST link A')", a);
  run("INSERT INTO certificates(system_id, name) VALUES (?, 'TEST cert')", b);
  run("INSERT INTO crypto_items(system_id, name) VALUES (?, 'TEST TLS')", a);
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('si-3', 'rev5', 'si', 'SI-3', 'TEST control', 'zz-ob-1')");
  run("INSERT INTO system_controls(system_id, control_id, owner_id, origin) VALUES (?, 'si-3', ?, 'overlay:cms-hva')", a, gone.id);
  run("INSERT INTO poam_items(system_id, weakness, severity, status, owner_id) VALUES (?, 'TEST owned', 'Low', 'Open', ?)", b, isso.id);
  run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST unowned', 'High', 'Open')", a);
  const d = saveDirective(admin, null, { number: "TEST BATCH 1", kind: "TASKORD", title: "TEST", issuer: "TEST", issued_on: "2026-12-01", ack_due: "2026-12-05", comply_due: "2027-01-31", report_due: null, actions: "TEST", reference: "", controls: "", pkg_query: "", pkg_versions: "" });
  assignSystems(admin, d, [a, b]);
  // Controls assessed and planned on either side of today, for postureStats' julian-day and bound-date rules.
  for (const [cid, last, freq, impl, planned] of [["ac-1", "2020-01-01", 365, "Planned", "2020-01-01"], ["ac-2", new Date().toISOString().slice(0, 10), 30, "Planned", null], ["ac-3", null, 365, "Implemented", null], ["au-2", "2026-01-01T10:00:00Z", 1000, "Partially Implemented", "2999-01-01"]] as const) {
    run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", cid, cid.slice(0, 2), cid.toUpperCase(), `zz-ob-${cid}`);
    run("INSERT INTO system_controls(system_id, control_id, last_assessed, assess_frequency_days, impl_status, planned_date, assess_status) VALUES (?,?,?,?,?,?, 'Satisfied')", b, cid, last, freq, impl, planned);
  }
  run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion, acceptance_expires) VALUES (?, 'TEST late', 'Very High', 'Risk Accepted', '2020-01-01', '2020-06-01')", b);
  const comp = Number(run("INSERT INTO components(system_id, name, kind) VALUES (?, 'TEST server', 'Hardware')", a).lastInsertRowid);
  run("INSERT INTO components(system_id, name, kind) VALUES (?, 'TEST app', 'Software')", a);
  run("INSERT INTO ia_products(system_id, component_id) VALUES (?, ?)", a, comp);
  run("INSERT INTO risk_assessments(system_id, title) VALUES (?, 'TEST risk')", a);
  run("INSERT INTO risk_assessments(system_id, title) VALUES (0, 'TEST org risk')");
  run("INSERT INTO facilities(system_id, name) VALUES (?, 'TEST room')", b);
  run("INSERT INTO incidents(system_id, title, category, detected_at) VALUES (?, 'TEST incident', 6, '2026-01-01T00:00:00Z')", a);
  run("INSERT INTO change_requests(system_id, title) VALUES (?, 'TEST change')", b);
  run("INSERT INTO ato_conditions(system_id, text) VALUES (?, 'TEST condition')", a);
  run("INSERT INTO maintenance_records(system_id, performed_on, kind, mode) VALUES (?, '2026-01-01', 'Inspection', 'On site')", a);
  const pt1 = Number(run("INSERT INTO pentests(system_id, title) VALUES (?, 'TEST pentest')", b).lastInsertRowid);
  const pt2 = Number(run("INSERT INTO pentests(system_id, title) VALUES (?, 'TEST pentest 2')", b).lastInsertRowid);
  run("INSERT INTO pentest_findings(pentest_id, title) VALUES (?, 'TEST f2'), (?, 'TEST f1'), (?, 'TEST f3')", pt2, pt1, pt2);
  run("INSERT INTO schedules(system_id, cycle_start) VALUES (?, '2025-06-01')", a);
  run("INSERT INTO schedule_milestones(system_id, key, title, planned, sort) VALUES (?, 'custom-1', 'TEST later', '2027-01-01', 1), (?, 'custom-2', 'TEST sooner', '2026-03-01', 2)", a, a);
  run("INSERT INTO suppliers(system_id, name) VALUES (?, 'TEST supplier')", a);
  // Accreditation facts: an appointed AO, a non-tailorable control, an authorization, a ConMon report, an item and a workflow.
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on) VALUES (?,?,?,?)", a, ao.id, "AO", "2026-01-02");
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on, expires_on) VALUES (?,?,?,?,?)", b, gone.id, "SO", "2020-01-02", "2021-01-01");
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('sc-28', 'rev5', 'sc', 'SC-28', 'TEST control', 'zz-ob-sc28')");
  run("INSERT INTO system_controls(system_id, control_id) VALUES (?, 'sc-28')", a);
  run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date) VALUES (?, 'ATO', 'Low', '2025-01-01')", a);
  run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date) VALUES (?, 'DATO', 'High', '2026-01-01')", a);
  run("INSERT INTO conmon_reports(system_id, month, posture, activity, summary, submitted_by, submitted_at) VALUES (?, '2026-11', '{}', '{}', '', ?, '2026-12-01')", a, admin.id);
  run("INSERT INTO accred_items(system_id, program, item_id, vals, attested) VALUES (?, 'icd503', 'TEST', '{}', 1)", a);
  run("INSERT INTO workflows(system_id, kind, stage, status, submitted_by) VALUES (?, 'ato', 0, 'Approved', ?)", a, admin.id);
  run("INSERT INTO workflows(system_id, kind, stage, status, submitted_by) VALUES (?, 'ato', 0, 'In Review', ?)", a, admin.id);
  run("INSERT INTO system_frameworks(system_id, target, added_by) VALUES (?, 'cmmc-l2-self', ?)", a, admin.id);
  run("INSERT INTO system_frameworks(system_id, target) VALUES (?, 'cmmc-l1')", a);
  // Controls a inherits from c (a common control provider), an assessment with results, an overdue milestone, PPSM entries.
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('ac-1', 'rev5', 'ac', 'AC-1', 'TEST control', 'zz-ob-ac-1')");
  run("INSERT INTO system_controls(system_id, control_id, impl_status, assess_status) VALUES (?, 'ac-1', 'Implemented', 'Satisfied')", c);
  run("INSERT INTO system_controls(system_id, control_id, control_type, inherited_from) VALUES (?, 'ac-1', 'Common', ?)", a, c);
  const as1 = Number(run("INSERT INTO assessments(system_id, name) VALUES (?, 'TEST assessment 1')", b).lastInsertRowid);
  const as2 = Number(run("INSERT INTO assessments(system_id, name) VALUES (?, 'TEST assessment 2')", b).lastInsertRowid);
  run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, assessed_at) VALUES (?, 'ac-1', '', 'Satisfied', '2026-01-01'), (?, 'ac-1', '', 'Other Than Satisfied', '2026-06-01')", as1, as2);
  const pm = Number(run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST ms', 'Low', 'Ongoing')", a).lastInsertRowid);
  run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?, 'TEST', '2020-01-01')", pm);
  run("INSERT INTO ppsm_entries(system_id, protocol, port_low, port_high, status) VALUES (?, 'TCP', 443, 443, 'Active'), (?, 'UDP', 53, 53, 'Removed')", a, a);
  const sb = Number(run("INSERT INTO sbom_documents(system_id, filename, sha256, format) VALUES (?, 'test.json', 'sha-test-batch', 'CycloneDX')", b).lastInsertRowid);
  run("INSERT INTO sbom_vulns(sbom_id, vuln_id) VALUES (?, 'CVE-2026-0001')", sb);
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'test.nessus', 'sha-test-batch-scan', 1)", a).lastInsertRowid);
  run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, ip, scan_end, credentialed) VALUES (?,?, 'host1', 'host1', '10.0.0.1', datetime('now'), 1)", imp, a);

  // Read by the metrics page.
  run("INSERT INTO contingency_tests(system_id, test_date, kind, result) VALUES (?, '2026-06-01', 'Tabletop exercise', 'Met'), (?, '2026-07-01', 'Tabletop exercise', NULL), (?, '2026-05-01', 'Backup restoration test', 'Met')", a, a, a);
  run("INSERT INTO contingency_profiles(system_id, plan_approved_on) VALUES (?, '2026-06-01')", a);
  run("UPDATE assessments SET status = 'Complete', end_date = '2026-10-01' WHERE id = ?", as1);
  const rv = Number(run("INSERT INTO recurring_reviews(system_id, title, first_due) VALUES (?, 'TEST review', '2020-01-01'), (?, 'TEST review 2', NULL)", a, a).lastInsertRowid);
  run("INSERT INTO review_events(review_id, done_on, outcome) VALUES (?, '2026-01-01', 'Completed'), (?, '2026-02-01', 'Completed')", rv, rv);
  run("INSERT INTO maintenance_personnel(system_id, name, organization) VALUES (?, 'TEST Zed', 'Acme'), (?, '', 'TEST Org'), (?, 'TEST Amy', 'Acme')", a, a, a);
  run("INSERT INTO external_providers(system_id, name) VALUES (?, 'TEST Zcloud'), (?, 'TEST Acloud')", a, a);
  const it = Number(run("INSERT INTO info_types(code, name, conf, integ, avail) VALUES ('PII', 'TEST PII', 'Moderate', 'Moderate', 'Low')").lastInsertRowid);
  run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail) VALUES (?, ?, 'Moderate', 'Moderate', 'Low')", b, it);
  run("UPDATE interconnections SET pii_shared = 1 WHERE name = 'TEST link A'");
  run("UPDATE privacy_assessments SET collects_pii = 'No' WHERE system_id = ?", b);
  run("INSERT INTO interconnections(system_id, name, pii_shared) VALUES (?, 'TEST pii link', 1)", b);
  run("INSERT INTO evidence_requests(system_id, title, due_date) VALUES (?, 'TEST overdue', '2020-01-01'), (?, 'TEST later', '2999-01-01')", a, a);
  run("INSERT INTO conmon_reports(system_id, month, posture, activity, summary, submitted_by, submitted_at) VALUES (?, ?, '{}', '{}', '', ?, ?)",
    b, new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7), admin.id, new Date().toISOString());

  // Read by the reminder digests.
  const art = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST old', 'Evidence', 'a', 'a', 'text/plain', 1, 'x'), (?, 'TEST plan', 'Plan', 'b', 'b', 'text/plain', 1, 'y')", a, a).lastInsertRowid);
  run("INSERT INTO artifacts(system_id, title, filename, stored_name, mime, size, sha256, supersedes_id) VALUES (?, 'TEST new', 'c', 'c', 'text/plain', 1, 'z', ?)", a, art - 1);
  run("UPDATE artifacts SET superseded_at = datetime('now') WHERE id = ?", art - 1);
  run("INSERT INTO media_sanitization(system_id, media_type, method, performed_on) VALUES (?, 'Disk', 'Purge', '2026-01-01'), (?, 'Tape', 'Destroy', '2026-02-01')", a, a);
  run("INSERT INTO fw_assessments(system_id, target, name, status, assessed_on) VALUES (?, 'cmmc-l1', 'TEST old', 'Completed', '2025-01-01'), (?, 'cmmc-l1', 'TEST new', 'Completed', '2026-01-01'), (?, 'cmmc-l1', 'TEST open', 'In progress', NULL)", a, a, a);
  run("INSERT INTO reciprocity(system_id, organization, status) VALUES (?, 'TEST Org B', 'Requested'), (?, 'TEST Org A', 'Accepted'), (?, 'TEST Org A', 'Accepted')", a, a, a);

  const look = (id: number) => ({
    holders: roleHolders(id), appts: [...appointments(id)], appt: appointmentPicture(id).conflicts, people: systemPersonnel(id), disabled: disabledRoleHolders(id),
    owners: ownerPicture(id), privacy: privacyRecord(id), privacyConflicts: privacyPicture(id).conflicts, sys: getSystem(id), reg: registrationPicture(id).checks,
    links: interconnections(id), directives: systemDirectives(id), certs: certificates(id), crypto: cryptoItems(id), posture: posture(id),
    stats: postureStats(id), maint: maintenanceRecords(id), changes: changesFor(id), changePic: changePicture(id), risks: risksFor(id), facilities: facilities(id),
    stigs: checklists(id), stigsAll: checklists(id, true), comps: components(id), hosts: seenHosts(id), incidents: incidentsFor(id), ia: iaProducts(id), pentests: pentestsFor(id),
    conditions: conditionsFor(id), sboms: sboms(id), suppliers: suppliers(id), sbomVulns: sbomVulns(id), accept: poamAcceptPicture(id),
    facts: facts(id), items: itemStates(id, "icd503"), workflow: lastWorkflow(id, "ato"),
    frameworks: requiredFrameworks(id), standings: systemStandings(id), audit: auditEvidence(id),
    ppsAll: ppsEntries(id), ppsLive: ppsEntries(id, false), providers: inheritedProviders(id), inherit: inheritPicture(id), ms: msPicture(id), results: resultRows(id),
    findings: findingCounts(id), sysStats: systemStats(id),
    scanHosts: scanHosts(id), scanHostsAll: scanHosts(id, true), cpProfile: profile(id), ptFindings: systemFindings(id), schedule: schedulePicture(id),
    arts: artifactsFor(id), artsAll: artifactsFor(id, true), sanit: sanitizationRecords(id), fwRem: fwReminderInput(id, "x"), recip: reciprocityFor(id),
    metricFacts: systemFacts(getSystem(id)!), reviews: reviews(id), events: reviewEvents(id), roster: maintenanceRoster(id), mkt: providerMarketplace(id, null), incPic: incidentPicture(id),
  });
  for (const id of [a, b, c]) assert.deepEqual(orgBatch(() => look(id)), look(id), `system ${id}`);
  // And the data is really there, so the comparison means something.
  const x = look(a);
  assert.ok(x.holders.length >= 3 && x.appts.length === 2 && x.links.length === 2 && x.crypto.length === 1 && x.directives.length === 1 && x.owners.controls.length === 1);
  assert.equal(look(b).disabled.length, 1);
  assert.ok(look(b).privacy && look(b).certs.length === 1);
  const y = look(b);
  assert.deepEqual([y.stats.total, y.stats.overdueAssessments, y.stats.implLate, y.stats.implNoDate, y.stats.poamOpen], [4, 1, 1, 1, 1]);
  assert.ok(x.comps.length === 2 && x.ia.length === 1 && x.risks.length === 1 && x.hosts.length === 1 && x.maint.length === 1 && y.sbomVulns.length === 1 && y.accept.expired.length === 1);
  const fx = x.facts as unknown as { aoUsers: string[]; aoAppointed: string[]; nonTailorableMissing: string[]; lastAuthorization: { decision: string } | null; lastConmon: string | null };
  assert.deepEqual([fx.aoUsers.length, fx.aoAppointed.length, fx.nonTailorableMissing, fx.lastAuthorization?.decision, fx.lastConmon, Object.keys(x.items), x.workflow?.status],
    [1, 1, ["AC-6(1)", "SA-22"], "DATO", "2026-11", ["TEST"], "In Review"]);
  assert.deepEqual(x.frameworks.map((f) => f.target), ["cmmc-l1", "cmmc-l2-self"]);
  assert.deepEqual([x.ppsAll.length, x.ppsLive.length, x.providers.length, x.inherit.problems.length >= 0, x.ms.overdue.length, y.results.length], [2, 1, 1, true, 1, 2]);
  const mf = x.metricFacts, mfb = y.metricFacts;
  assert.deepEqual([mf.cpTestedWithinYear, mf.cpx!.planCurrent, mf.cpx!.backupTested, mf.cpx!.lastResult, mf.cm!.evidenceOverdue, mf.incidents12mo, mf.inc ? 1 : 0, mfb.assessedWithinYear, mfb.cm!.reportedLast, mf.auth!.condOpen, mf.reviewsCurrent],
    [true, true, true, "Met", 1, 1, 1, true, true, 1, false]);
  assert.deepEqual([x.roster.map((r) => r.name), x.mkt.map((p) => p.name), x.events.length, x.reviews.length, x.incPic.open, look(b).privacyConflicts.length],
    [["TEST Amy", "TEST Zed", ""], ["TEST Acloud", "TEST Zcloud"], 2, 2, 1, 2]);
  assert.deepEqual([x.scanHosts.length, x.cpProfile?.plan_approved_on, y.ptFindings.map((f) => f.title), x.schedule.ms.map((m) => m.title), x.schedule.cycleStart, x.schedule.suggestedStart],
    [1, "2026-06-01", ["TEST f1", "TEST f2", "TEST f3"], ["TEST sooner", "TEST later"], "2025-06-01", "2026-01-02"]);
  assert.deepEqual([x.arts.map((r) => r.title), x.artsAll.length, x.sanit.map((r) => r.media_type), x.recip.length, x.fwRem ? 1 : 0],
    [["TEST new", "TEST plan"], 3, ["Tape", "Disk"], 3, 1]);
  assert.deepEqual(orgBatch(() => risksFor(0)), risksFor(0)); // organization-level risks
  assert.equal(risksFor(0).length, 1);
});
