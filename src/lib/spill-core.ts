// Spillage response (IR-9): where stored records may hold spilled text, how to find it without showing it, and how to
// redact it. Pure: the server runs the queries.
import { findIndicatorsInText } from "./handling-core.ts";

export const REMOVED = "[removed: spillage cleanup]";

/**
 * A place that can hold imported or derived text. `select` returns `id`, the searched columns and any link columns.
 * `redact` overwrites content columns ("{id}" becomes the row id, keeping identifiers unique); places without it are
 * reported only, with `note` saying why and what to do instead.
 */
export type Place = {
  key: string; label: string; table: string; idCol?: string; select: string; search: string[];
  redact?: Record<string, string | null>; note?: string; link?: (r: Record<string, unknown>) => string | null;
};

const sys = (r: Record<string, unknown>, tail: string) => (r.system_id ? `/systems/${r.system_id}${tail}` : null);

export const PLACES: Place[] = [
  { key: "integ_obs", label: "Security tool observations", table: "integ_obs", select: "SELECT id, finding_id, okey, title, description, remediation, raw, source_id, source_ref, status_orig FROM integ_obs",
    search: ["okey", "title", "description", "remediation", "raw", "source_id", "source_ref", "status_orig"],
    redact: { okey: "removed-obs-{id}", title: REMOVED, description: "", remediation: null, raw: "{}", source_id: "removed-{id}", source_ref: null, status_orig: null }, link: (r) => `/integrations/findings/${r.finding_id}` },
  { key: "integ_findings", label: "Security tool findings", table: "integ_findings", select: "SELECT id, fkey, title, status_note, exception_note, corr_why FROM integ_findings",
    search: ["fkey", "title", "status_note", "exception_note", "corr_why"], redact: { fkey: "removed-finding-{id}", title: REMOVED, status_note: null, exception_note: REMOVED, corr_why: "" }, link: (r) => `/integrations/findings/${r.id}` },
  { key: "integ_assets", label: "Security tool assets", table: "integ_assets", select: "SELECT id, name, hostname, fqdn, os, match_note, app_id FROM integ_assets",
    search: ["name", "hostname", "fqdn", "os", "match_note", "app_id"], redact: { name: "removed-asset-{id}", hostname: null, fqdn: null, os: null, match_note: null, app_id: null }, link: (r) => `/integrations/assets/${r.id}` },
  { key: "integ_asset_ids", label: "Asset identifiers used for matching", table: "integ_asset_ids", idCol: "rowid", select: "SELECT rowid AS id, asset_id, value FROM integ_asset_ids",
    search: ["value"], redact: { value: "removed-{id}" }, link: (r) => `/integrations/assets/${r.asset_id}` },
  { key: "integ_identities", label: "Security tool identities", table: "integ_identities", select: "SELECT id, account, domain, upn FROM integ_identities",
    search: ["account", "domain", "upn"], redact: { account: "removed-{id}", domain: "", upn: null } },
  { key: "integ_evidence", label: "Evidence references", table: "integ_evidence", select: "SELECT id, name, location, notes FROM integ_evidence",
    search: ["name", "location", "notes"], redact: { name: REMOVED, location: REMOVED, notes: "" }, link: () => "/integrations/evidence" },
  { key: "integ_runs", label: "Connector run records", table: "integ_runs", select: "SELECT id, connector_id, label, file_name, messages FROM integ_runs",
    search: ["label", "file_name", "messages"], redact: { label: "", file_name: null, messages: "[\"Removed during spillage cleanup.\"]" }, link: (r) => `/integrations/connectors/${r.connector_id}` },
  { key: "integ_connectors", label: "Connector errors and positions", table: "integ_connectors", select: "SELECT id, name, last_error, cursor FROM integ_connectors",
    search: ["name", "last_error", "cursor"], redact: { last_error: null, cursor: null }, note: "A connector's own name is not changed; rename it if the name itself matches.", link: (r) => `/integrations/connectors/${r.id}` },
  { key: "scan_imports", label: "Scan imports", table: "scan_imports", select: "SELECT id, system_id, report_name, filename, policy_name FROM scan_imports",
    search: ["report_name", "filename", "policy_name"], redact: { report_name: REMOVED, filename: REMOVED, policy_name: "" }, link: (r) => sys(r, "/scans") },
  { key: "scan_hosts", label: "Scanned hosts", table: "scan_hosts", select: "SELECT id, system_id, host_key, name, fqdn, netbios, os FROM scan_hosts",
    search: ["host_key", "name", "fqdn", "netbios", "os"], note: "Host identities are reported, not rewritten: they tie scans together. Remove the scan import if a host name itself is spilled.", link: (r) => sys(r, "/scans") },
  { key: "scan_findings", label: "Scan findings", table: "scan_findings", select: "SELECT f.id, h.system_id, f.plugin_name, f.synopsis, f.solution, f.output FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id",
    search: ["plugin_name", "synopsis", "solution", "output"], redact: { plugin_name: REMOVED, synopsis: "", solution: "", output: "" }, link: (r) => sys(r, "/scans") },
  { key: "stig_checklists", label: "STIG checklists", table: "stig_checklists", select: "SELECT id, system_id, host_name, host_fqdn, stig_title, filename FROM stig_checklists",
    search: ["host_name", "host_fqdn", "stig_title", "filename"], note: "Checklist identities are reported, not rewritten. Remove the checklist if its host or title is spilled.", link: (r) => sys(r, "/stigs") },
  { key: "stig_findings", label: "STIG checklist results", table: "stig_findings", select: "SELECT f.id, c.system_id, f.rule_title, f.finding_details, f.comments, f.fix_text, f.severity_justification FROM stig_findings f JOIN stig_checklists c ON c.id = f.checklist_id",
    search: ["rule_title", "finding_details", "comments", "fix_text", "severity_justification"], redact: { rule_title: REMOVED, finding_details: "", comments: "", fix_text: "", severity_justification: "" }, link: (r) => sys(r, "/stigs") },
  { key: "poam_items", label: "POA&M items", table: "poam_items", select: "SELECT id, system_id, weakness, description, remediation_plan, risk_acceptance, resources, poc FROM poam_items",
    search: ["weakness", "description", "remediation_plan", "risk_acceptance", "resources", "poc"], redact: { weakness: REMOVED, description: "", remediation_plan: REMOVED, risk_acceptance: "", resources: "", poc: "" },
    note: "An item already sent to eMASS is changed here only; correct the eMASS record through your eMASS procedure.", link: (r) => sys(r, `/poam/${r.id}`) },
  { key: "poam_milestones", label: "POA&M milestones", table: "poam_milestones", select: "SELECT m.id, p.system_id, m.poam_id, m.description FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id",
    search: ["description"], redact: { description: REMOVED }, link: (r) => sys(r, `/poam/${r.poam_id}`) },
  { key: "incidents", label: "Incidents", table: "incidents", select: "SELECT id, system_id, title, description, affected, root_cause, lessons, report_ref FROM incidents",
    search: ["title", "description", "affected", "root_cause", "lessons", "report_ref"], redact: { title: REMOVED, description: "", affected: "", root_cause: REMOVED, lessons: REMOVED, report_ref: "" }, link: (r) => sys(r, `/incidents/${r.id}`) },
  { key: "incident_events", label: "Incident timeline entries", table: "incident_events", select: "SELECT e.id, i.system_id, e.incident_id, e.text FROM incident_events e JOIN incidents i ON i.id = e.incident_id",
    search: ["text"], redact: { text: REMOVED }, link: (r) => sys(r, `/incidents/${r.incident_id}`) },
  // Authored RMF content, where pasted text most often lands.
  { key: "systems", label: "System descriptions", table: "systems", select: "SELECT id, id AS system_id, description, mission, boundary, environment, interconnections, users_description, conmon_strategy FROM systems",
    search: ["description", "mission", "boundary", "environment", "interconnections", "users_description", "conmon_strategy"],
    redact: { description: REMOVED, mission: "", boundary: "", environment: "", interconnections: "", users_description: "", conmon_strategy: "" }, link: (r) => sys(r, "/prepare") },
  { key: "system_controls", label: "Control implementations and parameter values", table: "system_controls", idCol: "rowid",
    select: "SELECT rowid AS id, system_id, control_id, impl_statement, responsible_role, tailoring_justification, provider_statement, customer_responsibility, param_values FROM system_controls",
    search: ["impl_statement", "responsible_role", "tailoring_justification", "provider_statement", "customer_responsibility", "param_values"],
    redact: { impl_statement: REMOVED, responsible_role: "", tailoring_justification: "", provider_statement: "", customer_responsibility: "", param_values: "{}" }, link: (r) => sys(r, `/controls/${r.control_id}`) },
  { key: "assessment_results", label: "Assessment results", table: "assessment_results", select: "SELECT r.id, a.system_id, r.assessment_id, r.evidence, r.finding FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id",
    search: ["evidence", "finding"], redact: { evidence: REMOVED, finding: "" }, link: (r) => sys(r, `/assess/${r.assessment_id}`) },
  { key: "risk_assessments", label: "Risk register entries", table: "risk_assessments", select: "SELECT id, system_id, title, threat, vulnerability, notes, response_plan, acceptance_rationale FROM risk_assessments",
    search: ["title", "threat", "vulnerability", "notes", "response_plan", "acceptance_rationale"],
    redact: { title: REMOVED, threat: "", vulnerability: "", notes: "", response_plan: "", acceptance_rationale: "" }, link: (r) => sys(r, "/risks") },
  { key: "interconnections", label: "Interconnections", table: "interconnections", select: "SELECT id, system_id, name, partner_system, partner_org, partner_poc, data_types, ports, security_controls, agreement_ref, notes FROM interconnections",
    search: ["name", "partner_system", "partner_org", "partner_poc", "data_types", "ports", "security_controls", "agreement_ref", "notes"],
    redact: { name: `${REMOVED} {id}`, partner_system: "", partner_org: "", partner_poc: "", data_types: "", ports: "", security_controls: "", agreement_ref: "", notes: "" }, link: (r) => sys(r, "/interconnections") },
  { key: "components", label: "Inventory components", table: "components", select: "SELECT id, system_id, name, location, ip_or_fqdn, serial, notes FROM components",
    search: ["name", "location", "ip_or_fqdn", "serial", "notes"], redact: { name: "removed-component-{id}", location: "", ip_or_fqdn: "", serial: "", notes: "" }, link: (r) => sys(r, `/inventory?edit=${r.id}`) },
  { key: "assessments", label: "Assessments (scope, methodology, summary)", table: "assessments", select: "SELECT id, system_id, name, scope, methodology, summary FROM assessments",
    search: ["name", "scope", "methodology", "summary"], redact: { name: REMOVED, scope: "", methodology: "", summary: "" }, link: (r) => sys(r, `/assess/${r.id}`) },
  { key: "evidence_requests", label: "Evidence requests", table: "evidence_requests", select: "SELECT id, system_id, title, detail, response, review_note FROM evidence_requests",
    search: ["title", "detail", "response", "review_note"], redact: { title: REMOVED, detail: "", response: "", review_note: "" }, link: (r) => sys(r, `/evidence?r=${r.id}#request`) },
  { key: "change_requests", label: "Change requests", table: "change_requests", select: "SELECT id, system_id, title, description, security_impact, analysis, decision_note FROM change_requests",
    search: ["title", "description", "security_impact", "analysis", "decision_note"], redact: { title: REMOVED, description: "", security_impact: "", analysis: "", decision_note: "" }, link: (r) => sys(r, "/monitor") },
  { key: "authorizations", label: "Authorization decisions", table: "authorizations", select: "SELECT id, system_id, conditions, rationale FROM authorizations",
    search: ["conditions", "rationale"], redact: { rationale: REMOVED, conditions: "" }, note: "A decision document already signed or sent outside this instance is changed here only.", link: (r) => sys(r, "/authorize") },
  { key: "workflow_events", label: "Approval comments", table: "workflow_events", select: "SELECT e.id, w.system_id, e.comment FROM workflow_events e JOIN workflows w ON w.id = e.workflow_id",
    search: ["comment"], redact: { comment: REMOVED }, link: (r) => sys(r, "/approvals") },
  { key: "privacy_assessments", label: "Privacy threshold and impact assessments", table: "privacy_assessments", idCol: "system_id",
    select: "SELECT system_id AS id, system_id, subjects, categories, other_pii, ssn_justification, purpose, uses, sources, methods, sharing_detail, safeguards, minimization, risks, impact_rationale, review_note FROM privacy_assessments",
    search: ["subjects", "categories", "other_pii", "ssn_justification", "purpose", "uses", "sources", "methods", "sharing_detail", "safeguards", "minimization", "risks", "impact_rationale", "review_note"],
    redact: { purpose: REMOVED, subjects: "", categories: "", other_pii: "", ssn_justification: "", uses: "", sources: "", methods: "", sharing_detail: "", safeguards: "", minimization: "", risks: "", impact_rationale: "", review_note: "" }, link: (r) => sys(r, "/privacy") },
  { key: "contingency_profiles", label: "Contingency plan profiles", table: "contingency_profiles", idCol: "system_id", select: "SELECT system_id AS id, system_id, alt_storage, alt_processing, telecom, backup_location, notes FROM contingency_profiles",
    search: ["alt_storage", "alt_processing", "telecom", "backup_location", "notes"], redact: { alt_storage: REMOVED, alt_processing: "", telecom: "", backup_location: "", notes: "" }, link: (r) => sys(r, "/contingency") },
  { key: "contingency_functions", label: "Contingency mission functions", table: "contingency_functions", select: "SELECT id, system_id, name, dependencies, procedure FROM contingency_functions",
    search: ["name", "dependencies", "procedure"], redact: { name: REMOVED, dependencies: "", procedure: "" }, link: (r) => sys(r, "/contingency") },
  { key: "contingency_tests", label: "Contingency plan tests", table: "contingency_tests", select: "SELECT id, system_id, scenario, participants, findings, outcomes FROM contingency_tests",
    search: ["scenario", "participants", "findings", "outcomes"], redact: { scenario: REMOVED, participants: "", findings: "", outcomes: "" }, link: (r) => sys(r, "/contingency") },
  { key: "ppsm_entries", label: "PPSM registry entries", table: "ppsm_entries", select: "SELECT id, system_id, hosts, remote, purpose FROM ppsm_entries",
    search: ["hosts", "remote", "purpose"], redact: { purpose: REMOVED, hosts: "", remote: "" }, link: (r) => sys(r, "/ppsm") },
  { key: "suppliers", label: "Supplier register", table: "suppliers", select: "SELECT id, system_id, name, products, notes FROM suppliers",
    search: ["name", "products", "notes"], redact: { name: `${REMOVED} {id}`, products: "", notes: "" }, link: (r) => sys(r, "/supply-chain") },
  { key: "access_requests", label: "Access requests", table: "access_requests", select: "SELECT id, system_id, justification, supervisor_note, approver_note FROM access_requests",
    search: ["justification", "supervisor_note", "approver_note"], redact: { justification: REMOVED, supervisor_note: "", approver_note: "" }, link: () => "/approvals" },
  { key: "conmon_reports", label: "Continuous monitoring reports", table: "conmon_reports", select: "SELECT id, system_id, summary, ack_note FROM conmon_reports",
    search: ["summary", "ack_note"], redact: { summary: REMOVED, ack_note: "" }, note: "A report already acknowledged by the AO keeps its frozen figures; only its text is changed.", link: (r) => sys(r, "/conmon") },
  { key: "recurring_reviews", label: "Recurring reviews", table: "recurring_reviews", select: "SELECT id, system_id, title, notes FROM recurring_reviews",
    search: ["title", "notes"], redact: { title: REMOVED, notes: "" }, link: (r) => sys(r, "/reviews") },
  { key: "policy_docs", label: "Policy and procedure library", table: "policy_docs", select: "SELECT id, title, owner, location, notes FROM policy_docs",
    search: ["title", "owner", "location", "notes"], redact: { title: REMOVED, owner: "", location: "", notes: "" }, note: "Uploaded policy files are not searched; replace a spilled file with a corrected version.", link: (r) => `/organization/policies?d=${r.id}#doc` },
  { key: "fw_assessments", label: "800-171 and CMMC assessments", table: "fw_assessments", select: "SELECT id, system_id, name, scope, cage_codes, assessor, assessment_uid, ssp_ref FROM fw_assessments",
    search: ["name", "scope", "cage_codes", "assessor", "assessment_uid", "ssp_ref"], redact: { name: REMOVED, scope: "", cage_codes: "", assessor: "", assessment_uid: "", ssp_ref: "" },
    note: "Results already submitted to SPRS or the CMMC instance of eMASS are changed here only; correct those through their own procedures.", link: (r) => sys(r, `/frameworks/${r.id}`) },
  { key: "fw_results", label: "800-171 and CMMC result notes", table: "fw_results", idCol: "rowid", select: "SELECT r.rowid AS id, a.system_id, r.assessment_id, r.req_id, r.note FROM fw_results r JOIN fw_assessments a ON a.id = r.assessment_id",
    search: ["note"], redact: { note: REMOVED }, link: (r) => sys(r, `/frameworks/${r.assessment_id}/${encodeURIComponent(String(r.req_id))}`) },
  { key: "fw_affirmations", label: "CMMC affirmations", table: "fw_affirmations", select: "SELECT f.id, a.system_id, f.assessment_id, f.official, f.official_title, f.contact FROM fw_affirmations f JOIN fw_assessments a ON a.id = f.assessment_id",
    search: ["official", "official_title", "contact"], redact: { official: REMOVED, official_title: "", contact: "" }, link: (r) => sys(r, `/frameworks/${r.assessment_id}`) },
  { key: "cmmc_assets", label: "CMMC asset scoping notes", table: "cmmc_assets", idCol: "component_id", select: "SELECT component_id AS id, system_id, note FROM cmmc_assets",
    search: ["note"], redact: { note: REMOVED }, link: (r) => sys(r, "/frameworks/scope") },
  { key: "fw_ssp", label: "SP 800-171 plan entries", table: "fw_ssp", idCol: "rowid", select: "SELECT rowid AS id, system_id, rev, req_id, statement, responsible FROM fw_ssp",
    search: ["statement", "responsible"], redact: { statement: REMOVED, responsible: "" }, link: (r) => sys(r, `/frameworks/ssp?rev=${r.rev}`) },
  { key: "fw_ssp_odp", label: "SP 800-171 Rev 3 parameter values", table: "fw_ssp_odp", idCol: "rowid", select: "SELECT rowid AS id, system_id, odp_id, value FROM fw_ssp_odp",
    search: ["value"], redact: { value: REMOVED }, link: (r) => sys(r, `/frameworks/ssp?rev=r3&family=${String(r.odp_id).slice(2, 7)}`) },
  { key: "media_sanitization", label: "Media sanitization records", table: "media_sanitization", select: "SELECT id, system_id, description, serial, tool, performed_by, verified_by, notes FROM media_sanitization",
    search: ["description", "serial", "tool", "performed_by", "verified_by", "notes"], redact: { description: REMOVED, serial: "", tool: "", performed_by: "", verified_by: "", notes: "" }, link: (r) => sys(r, "/inventory/sanitization") },
  { key: "role_appointments", label: "Role appointments", table: "role_appointments", idCol: "rowid", select: "SELECT rowid AS id, system_id, appointed_by, reference FROM role_appointments",
    search: ["appointed_by", "reference"], redact: { appointed_by: REMOVED, reference: "" }, link: (r) => sys(r, "/prepare#roles") },
  { key: "org_odp", label: "Organization values for SP 800-171 Rev 3 parameters", table: "org_odp", idCol: "rowid", select: "SELECT rowid AS id, odp_id, value, source FROM org_odp",
    search: ["value", "source"], redact: { value: REMOVED, source: "" }, link: () => "/frameworks/odp" },
  { key: "org_params", label: "Organization values for SP 800-53 parameters", table: "org_params", idCol: "rowid", select: "SELECT rowid AS id, rev, param_id, value, source FROM org_params",
    search: ["value", "source"], redact: { value: REMOVED, source: "" }, link: (r) => `/catalog/parameters?rev=${r.rev}` },
  { key: "crypto_items", label: "Cryptographic inventory", table: "crypto_items", select: "SELECT id, system_id, name, algorithms, module, vendor, cmvp_cert, pq_plan, notes FROM crypto_items",
    search: ["name", "algorithms", "module", "vendor", "cmvp_cert", "pq_plan", "notes"], redact: { name: `${REMOVED} {id}`, algorithms: "", module: "", vendor: "", cmvp_cert: "", pq_plan: "", notes: "" }, link: (r) => sys(r, "/crypto") },
  { key: "fw_ssp_versions", label: "Published SP 800-171 plans", table: "fw_ssp_versions", select: "SELECT id, system_id, title, approved_by, snapshot FROM fw_ssp_versions",
    search: ["title", "approved_by", "snapshot"], redact: { title: REMOVED, approved_by: "", snapshot: "{}" },
    note: "A published version's content is replaced; its record and SHA-256 stay, and it shows as removed. Publish a corrected version.", link: (r) => sys(r, `/frameworks/ssp/print?v=${r.id}`) },
  { key: "reciprocity", label: "Reciprocity records", table: "reciprocity", select: "SELECT id, system_id, organization, poc, basis, conditions, notes FROM reciprocity",
    search: ["organization", "poc", "basis", "conditions", "notes"], redact: { organization: REMOVED, poc: "", basis: "", conditions: "", notes: "" }, link: (r) => sys(r, "/authorize#reciprocity") },
  { key: "ato_conditions", label: "Conditions of authorization", table: "ato_conditions", select: "SELECT id, system_id, text, evidence FROM ato_conditions",
    search: ["text", "evidence"], redact: { text: REMOVED, evidence: "" }, link: (r) => sys(r, "/authorize#conditions") },
  { key: "contract_subs", label: "Subcontractors on contracts", table: "contract_subs", select: "SELECT id, contract_id, name, cage, uid, poc, notes FROM contract_subs",
    search: ["name", "cage", "uid", "poc", "notes"], redact: { name: `${REMOVED} {id}`, uid: "", poc: "", notes: "" }, note: "The CAGE code is kept so the record stays identifiable; correct it on the Contracts page if it is itself spilled.", link: (r) => `/compliance/contracts#c${r.contract_id}` },
  { key: "contracts", label: "Contracts", table: "contracts", select: "SELECT id, number, title, customer, notes FROM contracts",
    search: ["number", "title", "customer", "notes"], redact: { title: REMOVED, customer: "", notes: "" }, note: "The contract number is kept so the record stays identifiable; correct it on the Contracts page if it is itself spilled.", link: (r) => `/compliance/contracts#c${r.id}` },
  { key: "system_frameworks", label: "Required frameworks", table: "system_frameworks", idCol: "rowid", select: "SELECT rowid AS id, system_id, target, basis FROM system_frameworks",
    search: ["basis"], redact: { basis: REMOVED }, link: (r) => sys(r, "/frameworks") },
  { key: "comments", label: "Comments", table: "comments", select: "SELECT id, system_id, entity, ref, body FROM comments", search: ["body"], redact: { body: REMOVED } },
  { key: "artifacts", label: "Artifact titles and file names", table: "artifacts", select: "SELECT id, system_id, title, filename FROM artifacts",
    search: ["title", "filename"], note: "Only titles and file names are searched, not the stored files. Remove or replace the artifact itself.", link: (r) => sys(r, "/artifacts") },
  { key: "audit_log", label: "Audit log", table: "audit_log", select: "SELECT id, action, details FROM audit_log",
    search: ["action", "details"], note: "The audit log is tamper-evident (AU-9), so entries are reported, never rewritten. Handle them through your audit record procedure." },
];

export type Match = { place: string; id: number; hits: number[]; link: string | null };

/** Positions of the terms found in a row's searched columns, decoding JSON escapes as the import screen does. */
export const rowHits = (row: Record<string, unknown>, cols: string[], words: string[]) =>
  findIndicatorsInText(cols.map((c) => (row[c] == null ? "" : String(row[c]))).join("\n"), words);

/**
 * The UPDATE that redacts one row of a place, with "{id}" filled in. Only text that is there is overwritten: an empty
 * or missing value stays as it was, so redaction never makes a note or exception appear where there was none.
 */
export function redactStatement(p: Place, id: number): { sql: string; params: (string | number | null)[] } | null {
  if (!p.redact) return null;
  const cols = Object.keys(p.redact);
  return {
    sql: `UPDATE ${p.table} SET ${cols.map((c) => `${c} = CASE WHEN ${c} IS NULL OR ${c} = '' THEN ${c} ELSE ? END`).join(", ")} WHERE ${p.idCol ?? "id"} = ?`,
    params: [...cols.map((c) => { const v = p.redact![c]; return v == null ? null : v.replace("{id}", String(id)); }), id],
  };
}
