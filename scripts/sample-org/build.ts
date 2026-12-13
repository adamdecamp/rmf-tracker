// Fills an empty database with a sample organization for people evaluating RAMP: accounts for each role, four systems at
// different points in the RMF, statements, an assessment with findings, POA&M items, an authorization with conditions,
// inventory, interconnections and a CMMC Level 2 assessment with an external C3PAO assessor. Everything here is made up:
// example.test names, 10.0.0.0/8 addresses, no real organization, person, product version or finding. Dates are relative to
// the day it runs, so the sample never looks stale. Run through scripts/sample-org/run.ts (pnpm sample), never on a real
// deployment's data directory.
import crypto from "node:crypto";
import { all, get, run, setSetting, tx } from "../../src/lib/db.ts";
import { audit, hashPassword, type User } from "../../src/lib/auth.ts";
import { ensureCatalog } from "../../src/lib/catalog.ts";
import { applyBaseline, ensureReady, recomputeCategorization } from "../../src/lib/systems.ts";
import { STEPS, TASKS } from "../../src/lib/rmf.ts";

export const SAMPLE_ORG_NAME = "Example Agency (sample organization)";
export const SAMPLE_BANNER = "SAMPLE ORGANIZATION // MADE-UP DATA";

export type SampleAccount = { username: string; name: string; role: string; password: string };

/** Today plus n days, as YYYY-MM-DD. */
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** True when the database already holds an organization (any account); the sample goes only into an empty one. */
export const hasOrganization = () => !!get("SELECT 1 AS x FROM users LIMIT 1");
/** True when the database was made by this script. */
export const isSampleOrg = () => get<{ value: string }>("SELECT value FROM settings WHERE key = 'sample_org'")?.value === "1";

const ACCOUNTS: [username: string, name: string, role: string][] = [
  ["sample.admin", "Alex Admin (sample)", "Administrator"],
  ["sample.owner", "Sam Owner (sample)", "System owner"],
  ["sample.isso", "Iris Officer (sample)", "ISSO"],
  ["sample.issm", "Morgan Manager (sample)", "ISSM"],
  ["sample.sca", "Casey Assessor (sample)", "Control assessor (SCA)"],
  ["sample.ao", "Avery Official (sample)", "Authorizing official"],
  ["sample.c3pao", "Jordan Lead (sample)", "External C3PAO assessor"],
];

/** Statements for a few controls, worded the way a real SSP would put them, about the made-up systems. */
const STATEMENTS: Record<string, string> = {
  "ac-2": "Accounts are requested through the service desk, approved by the account's supervisor and the ISSO, and created by the system administrators. The ISSO reviews all accounts every 90 days and disables accounts unused for 35 days.",
  "ac-3": "Access is role based. The application checks each request against the user's assigned role; administrators cannot read grant applications without a second role.",
  "ac-7": "Accounts lock for 15 minutes after 3 failed sign-ins within 15 minutes.",
  "au-2": "The system logs sign-ins, sign-outs, failed sign-ins, privilege use, changes to accounts and roles, and changes to application data. The event list is reviewed each year by the ISSO.",
  "au-6": "The security operations team reviews audit alerts daily and the ISSO reviews a weekly summary.",
  "cm-6": "Servers are built from the hardened agency image and checked weekly against the configuration baseline; deviations are tracked in the POA&M.",
  "cm-8": "The system's components are listed in RAMP's inventory and reconciled with the weekly discovery scan.",
  "ia-2": "Users sign in with their agency smart card. Privileged users also sign in with a smart card; no shared accounts exist.",
  "ra-5": "Authenticated vulnerability scans run weekly. High findings are fixed within 30 days and moderate within 90.",
  "sc-7": "The application sits behind the platform's web application firewall in a dedicated subnet; only HTTPS from the agency network reaches it.",
  "sc-8": "All traffic uses TLS 1.2 or later with FIPS-validated modules.",
  "si-2": "Operating system patches are applied monthly in the maintenance window, and critical patches within 7 days.",
};

/** Builds the sample organization. The database must be empty (no accounts); returns the accounts with their passwords. */
export function buildSampleOrg(): SampleAccount[] {
  if (hasOrganization()) throw new Error("This data directory already holds an organization. The sample goes only into an empty one.");
  ensureReady();
  ensureCatalog();
  const accounts: SampleAccount[] = ACCOUNTS.map(([username, name, role]) => ({ username, name, role, password: crypto.randomBytes(15).toString("base64url") }));
  const ids: Record<string, number> = {};
  tx(() => {
    for (const a of accounts)
      ids[a.username] = Number(run("INSERT INTO users(username, display_name, email, password_hash, is_admin, external_org) VALUES (?,?,?,?,?,?)",
        a.username, a.name, `${a.username}@example.test`, hashPassword(a.password), a.username === "sample.admin" ? 1 : 0, a.username === "sample.c3pao" ? "Example C3PAO (sample)" : null).lastInsertRowid);
    setSetting("sample_org", "1");
    setSetting("org_name", SAMPLE_ORG_NAME);
    setSetting("classification_banner", SAMPLE_BANNER);
    setSetting("network_mode", "airgapped");
    setSetting("login_banner_mode", "generic");
    setSetting("account_requests", "0");
  });
  const admin = get<User>("SELECT * FROM users WHERE id = ?", ids["sample.admin"])!;
  const hq = Number(run("INSERT INTO org_units(name) VALUES ('Headquarters (sample)')").lastInsertRowid);
  const field = Number(run("INSERT INTO org_units(name, parent_id) VALUES ('Field Operations (sample)', ?)", hq).lastInsertRowid);

  type Sys = { name: string; acronym: string; type: string; ccp?: boolean; unit: number; cia: [string, string, string]; lifecycle: string; step: string; ato?: [string, number, number]; description: string; mission: string; boundary: string };
  const mkSystem = (s: Sys) => {
    const id = Number(run(`INSERT INTO systems(name, acronym, description, mission, boundary, system_type, is_ccp, control_rev, conf, integ, avail, categorization_status, lifecycle,
      current_step, org_unit_id, registered_at, ato_status, ato_date, ato_expiration, users_description, environment) VALUES (?,?,?,?,?,?,?, 'rev5', ?,?,?, ?,?,?,?, ?,?,?,?,?,?)`,
      s.name, s.acronym, s.description, s.mission, s.boundary, s.type, s.ccp ? 1 : 0, ...s.cia, s.step === "categorize" ? "draft" : "approved", s.lifecycle, s.step, s.unit,
      `${day(-400)} 09:00:00`, s.ato?.[0] ?? "Not Authorized", s.ato ? day(s.ato[1]) : null, s.ato ? day(s.ato[2]) : null,
      "Agency staff and approved contractors (sample).", "Agency data center and the agency's cloud platform (sample).").lastInsertRowid);
    const roles: [string, string][] = [["sample.owner", "SO"], ["sample.isso", "ISSO"], ["sample.issm", "ISSM"], ["sample.sca", "SCA"], ["sample.ao", "AO"]];
    for (const [u, r] of roles) run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", id, ids[u], r);
    // RMF tasks: complete through the step before the current one, the current step under way.
    const at = STEPS.findIndex((x) => x.id === s.step);
    for (const t of TASKS) {
      const i = STEPS.findIndex((x) => x.id === t.step);
      if (i < at || (i === at && s.step !== "monitor" && t.id.endsWith("-1")))
        run("INSERT OR IGNORE INTO task_status(system_id, task_id, status, notes, updated_by, updated_at) VALUES (?,?,?,?,?, datetime('now'))", id, t.id, i < at ? "Complete" : "In Progress", "", ids["sample.isso"]);
      else if (i === at) run("INSERT OR IGNORE INTO task_status(system_id, task_id, status, notes, updated_by, updated_at) VALUES (?,?, 'In Progress', '', ?, datetime('now'))", id, t.id, ids["sample.isso"]);
    }
    run("INSERT INTO registrations(system_id, classification, networks, fisma_reportable, mission_criticality) VALUES (?, 'CUI', ?, 1, 'Mission Support')", id, JSON.stringify(s.ccp ? ["Agency intranet", "Commercial cloud"] : ["Agency intranet"]));
    return id;
  };

  const ecp = mkSystem({ name: "Enterprise Cloud Platform (sample)", acronym: "ECP", type: "Common Control Provider", ccp: true, unit: hq, cia: ["Moderate", "Moderate", "Moderate"],
    lifecycle: "Operations & Maintenance", step: "monitor", ato: ["ATO", -500, 595],
    description: "The agency's shared hosting platform: network, identity, logging and physical protection for the applications on it.",
    mission: "Provide secure, common hosting so applications inherit the platform's controls.", boundary: "Platform network, hypervisors, identity service and log service in the agency data center." });
  const gmp = mkSystem({ name: "Grants Management Portal (sample)", acronym: "GMP", type: "Major Application", unit: hq, cia: ["Moderate", "Moderate", "Low"],
    lifecycle: "Operations & Maintenance", step: "monitor", ato: ["ATO with Conditions", -300, 795],
    description: "Web application where applicants submit grant applications and agency staff review and award them.",
    mission: "Receive, review and award grants, and track grantee reporting.", boundary: "Web and application servers and the application database, hosted on the Enterprise Cloud Platform." });
  const fim = mkSystem({ name: "Field Inspection Mobile App (sample)", acronym: "FIM", type: "Major Application", unit: field, cia: ["Moderate", "Moderate", "Low"],
    lifecycle: "Development", step: "implement",
    description: "Mobile app inspectors use to record site inspections offline and upload them when back on the network.",
    mission: "Let field inspectors record inspections on site.", boundary: "The mobile app, its sync service and database on the Enterprise Cloud Platform." });
  const cce = mkSystem({ name: "Contractor CUI Enclave (sample)", acronym: "CCE", type: "Enclave", unit: field, cia: ["Moderate", "Moderate", "Low"],
    lifecycle: "Operations & Maintenance", step: "assess",
    description: "Enclave where a support contractor handles the agency's Controlled Unclassified Information, assessed against CMMC Level 2.",
    mission: "Process CUI for the support contract inside a separate, assessed enclave.", boundary: "Virtual desktops, file share and identity tenant used by the contractor's team." });

  // Categorization: the organization-defined information types RAMP ships with.
  const it = (code: string) => get<{ id: number }>("SELECT id FROM info_types WHERE code = ?", code)?.id;
  for (const [sys, codes] of [[gmp, ["PII", "CUI"]], [fim, ["PII"]], [cce, ["CUI"]], [ecp, ["CUI"]]] as [number, string[]][])
    for (const c of codes) { const t = it(c); if (t) run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail, justification) SELECT ?, id, conf, integ, avail, ? FROM info_types WHERE id = ?", sys, "Sample categorization.", t); }
  for (const s of [gmp, fim, cce, ecp]) recomputeCategorization(s);
  run("UPDATE systems SET categorization_status = 'approved' WHERE id IN (?,?,?)", gmp, cce, ecp);

  // Baselines, then a spread of statuses: the authorized systems mostly done, the one in development mostly planned.
  const statuses = (id: number, impl: string[], assess: string[]) => run(`UPDATE system_controls SET
      impl_status = CASE (rowid % ${impl.length}) ${impl.map((v, k) => `WHEN ${k} THEN '${v}'`).join(" ")} END,
      assess_status = CASE (rowid % ${assess.length}) ${assess.map((v, k) => `WHEN ${k} THEN '${v}'`).join(" ")} END,
      last_assessed = CASE WHEN rowid % ${assess.length} = ${assess.length - 1} THEN NULL ELSE date('now', '-' || (rowid % 330) || ' days') END,
      responsible_role = 'ISSO' WHERE system_id = ?`, id);
  applyBaseline(ecp, "nist-moderate"); applyBaseline(gmp, "nist-moderate"); applyBaseline(fim, "nist-moderate"); applyBaseline(cce, "nist-moderate");
  statuses(ecp, ["Implemented", "Implemented", "Implemented", "Implemented", "Partially Implemented"], ["Satisfied", "Satisfied", "Satisfied", "Not Assessed"]);
  statuses(gmp, ["Implemented", "Implemented", "Implemented", "Partially Implemented", "Planned", "Implemented"], ["Satisfied", "Satisfied", "Satisfied", "Not Assessed"]);
  statuses(fim, ["Planned", "Planned", "Implemented", "Partially Implemented"], ["Not Assessed"]);
  statuses(cce, ["Implemented", "Implemented", "Partially Implemented", "Implemented"], ["Satisfied", "Not Assessed"]);
  run("UPDATE system_controls SET last_assessed = NULL, assess_status = 'Not Assessed' WHERE system_id = ?", fim);
  run("UPDATE system_controls SET planned_date = ? WHERE system_id IN (?, ?) AND impl_status IN ('Planned', 'Partially Implemented')", day(120), gmp, fim);
  for (const sys of [gmp, cce, ecp]) for (const [c, text] of Object.entries(STATEMENTS))
    run("UPDATE system_controls SET impl_statement = ?, impl_status = 'Implemented' WHERE system_id = ? AND control_id = ?", text, sys, c);
  // The platform offers its physical, environmental and media protection as common controls; the portal inherits them.
  run("UPDATE system_controls SET offered_as_common = 1, impl_status = 'Implemented', impl_statement = 'Provided by the platform for every application it hosts: the data center''s physical and environmental protections (sample).' WHERE system_id = ? AND (control_id LIKE 'pe-%' OR control_id LIKE 'mp-%')", ecp);
  run(`UPDATE system_controls SET control_type = 'Common', inherited_from = ?, impl_status = 'Implemented', impl_statement = '' WHERE system_id IN (?, ?)
      AND control_id IN (SELECT control_id FROM system_controls WHERE system_id = ? AND offered_as_common = 1)`, ecp, gmp, fim, ecp);

  // The portal's annual assessment, with two findings that became POA&M items.
  const asmt = Number(run(`INSERT INTO assessments(system_id, name, kind, status, assessor_id, independent, start_date, end_date, scope, methodology, summary, control_ids)
      VALUES (?, 'Annual assessment (sample)', 'Annual', 'Complete', ?, 1, ?, ?, 'The controls in the portal''s boundary that are not inherited.', 'Examine, interview and test per SP 800-53A.', 'Most controls satisfied; two findings on account review and patching.', ?)`,
    gmp, ids["sample.sca"], day(-75), day(-60), JSON.stringify(Object.keys(STATEMENTS))).lastInsertRowid);
  for (const c of Object.keys(STATEMENTS)) {
    const ots = c === "ac-2" || c === "si-2";
    run("INSERT INTO assessment_results(assessment_id, control_id, result, methods, evidence, finding, severity, assessed_by, assessed_at) VALUES (?,?,?,?,?,?,?,?,?)",
      asmt, c, ots ? "Other Than Satisfied" : "Satisfied", "Examine, Interview", "Sample evidence reviewed with the ISSO.",
      c === "ac-2" ? "Two accounts of departed staff were still enabled after 35 days of inactivity." : c === "si-2" ? "Three servers were missing the previous month's operating system patches." : "",
      ots ? "Moderate" : null, ids["sample.sca"], `${day(-62)} 15:00:00`);
    run("UPDATE system_controls SET assess_status = ?, last_assessed = ? WHERE system_id = ? AND control_id = ?", ots ? "Other Than Satisfied" : "Satisfied", day(-62), gmp, c);
  }
  const poam = (sys: number, control: string, weakness: string, severity: string, status: string, due: number, milestones: [string, number, boolean][], extra: { assessment?: number; acceptance?: string } = {}) => {
    const p = Number(run(`INSERT INTO poam_items(system_id, control_id, assessment_id, weakness, description, source, severity, likelihood, impact, status, poc, resources, scheduled_completion,
        remediation_plan, risk_acceptance, owner_id, accepted_by, accepted_at, acceptance_expires) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      sys, control, extra.assessment ?? null, weakness, `${weakness} (sample finding)`, extra.assessment ? "Security control assessment" : "Continuous monitoring", severity, severity, severity, status,
      "Iris Officer (sample)", "Existing staff", day(due), milestones.map((m) => m[0]).join("; "), extra.acceptance ?? "", ids["sample.isso"],
      extra.acceptance ? ids["sample.ao"] : null, extra.acceptance ? day(-20) : null, extra.acceptance ? day(345) : null).lastInsertRowid);
    for (const [text, d, done] of milestones) run("INSERT INTO poam_milestones(poam_id, description, due_date, status, completed_at) VALUES (?,?,?,?,?)", p, text, day(d), done ? "Complete" : "Pending", done ? day(d) : null);
    return p;
  };
  poam(gmp, "ac-2", "Inactive accounts not disabled on time", "Moderate", "Ongoing", 30, [["Disable the two accounts found", -55, true], ["Automate the 35-day disable job", 20, false]], { assessment: asmt });
  poam(gmp, "si-2", "Monthly patches missed on three servers", "Moderate", "Open", 45, [["Patch the three servers", -10, false], ["Add the servers to the patch schedule", 40, false]], { assessment: asmt });
  poam(gmp, "cm-6", "Two configuration settings differ from the hardened image", "Low", "Risk Accepted", 300, [["Document the business need", -25, true]], { acceptance: "The vendor's application needs both settings; compensating monitoring is in place (sample)." });
  poam(fim, "ia-2", "Mobile app does not yet require multifactor sign-in", "High", "Open", 90, [["Choose the authenticator", 15, false], ["Release the update with MFA", 85, false]]);
  poam(cce, "au-6", "Audit review not documented for the enclave", "Low", "Completed", -5, [["Start the weekly review log", -30, true]]);
  run("UPDATE poam_items SET completed_at = ? WHERE status = 'Completed'", day(-5));
  // Opened when found: the assessment's findings two months ago, the others earlier in the year.
  run("UPDATE poam_items SET created_at = CASE WHEN assessment_id IS NOT NULL THEN ? ELSE ? END, updated_at = ?", `${day(-60)} 16:00:00`, `${day(-150)} 10:00:00`, `${day(-10)} 10:00:00`);

  // The portal's authorization, with two conditions; the platform's plain ATO.
  const auth = Number(run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date, termination_date, conditions, rationale, decided_by) VALUES (?, 'ATO with Conditions', 'Moderate', ?, ?, ?, ?, ?)",
    gmp, day(-300), day(795), "Close the account review finding; run a contingency plan test before the next annual assessment.", "Residual risk is moderate and accepted with the conditions (sample).", ids["sample.ao"]).lastInsertRowid);
  run("INSERT INTO ato_conditions(system_id, authorization_id, text, due_date, owner_id, created_by) VALUES (?,?,?,?,?,?)", gmp, auth, "Close the inactive account finding (AC-2).", day(30), ids["sample.isso"], ids["sample.ao"]);
  run("INSERT INTO ato_conditions(system_id, authorization_id, text, due_date, owner_id, status, evidence, closed_on, closed_by, created_by) VALUES (?,?,?,?,?, 'Met', 'Tabletop exercise held; report in the evidence library (sample).', ?,?,?)",
    gmp, auth, "Test the contingency plan (CP-4).", day(-100), ids["sample.owner"], day(-110), ids["sample.ao"], ids["sample.ao"]);
  run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date, termination_date, rationale, decided_by) VALUES (?, 'ATO', 'Low', ?, ?, 'Platform controls satisfied (sample).', ?)", ecp, day(-500), day(595), ids["sample.ao"]);

  // Inventory, on example.test names and 10.0.0.0/8 addresses.
  const comp = (sys: number, name: string, kind: string, vendor: string, version: string, ip: string, os = "") =>
    run("INSERT INTO components(system_id, name, kind, vendor, version, location, ip_or_fqdn, os, approval_status) VALUES (?,?,?,?,?,?,?,?, 'Approved')", sys, name, kind, vendor, version, "Agency data center (sample)", ip, os);
  comp(gmp, "gmp-web-01", "Hardware", "Example Hardware Co.", "", "10.20.1.11", "Example Linux 9");
  comp(gmp, "gmp-web-02", "Hardware", "Example Hardware Co.", "", "10.20.1.12", "Example Linux 9");
  comp(gmp, "gmp-db-01", "Hardware", "Example Hardware Co.", "", "10.20.2.21", "Example Linux 9");
  comp(gmp, "Portal application", "Software", "Example Agency", "4.2", "portal.example.test");
  comp(gmp, "Application database", "Data store", "Example DB Co.", "15", "db.portal.example.test");
  comp(ecp, "ecp-hv-01", "Hardware", "Example Hardware Co.", "", "10.10.0.5", "Example Hypervisor 8");
  comp(ecp, "Identity service", "Service", "Example Agency", "", "idp.example.test");
  comp(ecp, "Log service", "Service", "Example Agency", "", "logs.example.test");
  comp(fim, "Inspection app", "Software", "Example Agency", "0.9 (beta)", "inspect.example.test");
  comp(cce, "Virtual desktop pool", "Service", "Example Desktops Inc.", "", "vdi.cce.example.test");
  comp(cce, "CUI file share", "Data store", "Example Storage Co.", "", "10.30.4.40");

  // Interconnections: the portal to the platform under a signed ISA, and to an outside payments service whose MOU is close to expiring.
  const ic = (sys: number, name: string, partner: string, org: string, partnerId: number | null, ato: string, type: string, ref: string, signed: number | null, expires: number | null, data: string) =>
    run(`INSERT INTO interconnections(system_id, name, partner_system, partner_org, partner_system_id, partner_ato, partner_ato_expiration, partner_impact, direction, method, data_types, classification,
        ports, agreement_type, agreement_ref, signed_date, expiration_date, local_signatory, partner_signatory, status) VALUES (?,?,?,?,?,?,?, 'Moderate', 'Bidirectional', 'HTTPS (TLS 1.2+)', ?, 'CUI', 'TCP 443', ?,?,?,?, 'Avery Official (sample)', 'Partner AO (sample)', 'Active')`,
      sys, name, partner, org, partnerId, ato, partnerId ? day(595) : day(200), data, type, ref, signed === null ? null : day(signed), expires === null ? null : day(expires));
  ic(gmp, "Portal to platform services", "Enterprise Cloud Platform (sample)", "Example Agency", ecp, "ATO", "ISA", "ISA-SAMPLE-001", -300, 430, "Application logs, sign-in requests");
  ic(gmp, "Grant payments", "Example Payments Service (sample)", "Example Payments Bureau (sample)", null, "ATO", "MOU", "MOU-SAMPLE-014", -700, 25, "Award amounts, grantee bank references");
  ic(cce, "Enclave to contractor email", "Contractor mail service (sample)", "Example Contractor LLC (sample)", null, "Unknown", "None", "", null, null, "CUI attachments");

  // CMMC Level 2 assessment of the enclave by an external C3PAO, in progress, with the assessor assigned.
  const fw = Number(run("INSERT INTO fw_assessments(system_id, target, name, scope, created_by) VALUES (?, 'cmmc-l2-c3pao', 'CMMC Level 2 certification (sample)', 'The Contractor CUI Enclave and its identity tenant.', ?)", cce, admin.id).lastInsertRowid);
  for (const [req, result] of [["AC.L2-3.1.1", "MET"], ["AC.L2-3.1.2", "MET"], ["AU.L2-3.3.1", "MET"], ["IA.L2-3.5.3", "NOT MET"], ["SC.L2-3.13.11", "MET"]] as const)
    run("INSERT INTO fw_results(assessment_id, req_id, result, note, updated_by) VALUES (?,?,?,?,?)", fw, req, result, result === "NOT MET" ? "Multifactor sign-in not enforced for the file share's admin accounts (sample)." : "", ids["sample.c3pao"]);
  run("INSERT INTO fw_assessors(assessment_id, user_id, added_by) VALUES (?,?,?)", fw, ids["sample.c3pao"], admin.id);
  for (const [key, planned, done, owner] of [["request", -60, -60, "Morgan Manager"], ["agreement", -45, -44, "Morgan Manager"], ["scope", -30, -30, "Iris Officer"], ["plan", -14, -12, "Jordan Lead"], ["readiness", -7, -7, "Jordan Lead"], ["kickoff", -3, -3, "Jordan Lead"], ["evidence", 10, null, "Jordan Lead"], ["briefing", 21, null, "Jordan Lead"]] as const)
    run("INSERT INTO fw_cap(assessment_id, key, planned_on, done_on, owner) VALUES (?,?,?,?,?)", fw, key, day(planned), done === null ? null : day(done), `${owner} (sample)`);

  audit(admin, "Created the sample organization", { details: { systems: all("SELECT id FROM systems").length, accounts: accounts.length } });
  return accounts;
}
