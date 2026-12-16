import "server-only";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { hashEntry, GENESIS, type AuditRow } from "./audit-chain-core";
import { KNOWN_FAMILIES } from "./profiles-core";

export const APP_ROOT = path.resolve(process.env.RMF_APP_ROOT ?? process.cwd());
export const DATA_DIR = path.resolve(process.env.RMF_DATA_DIR ?? path.join(APP_ROOT, "data", "runtime"));
export const UPLOAD_DIR = path.join(DATA_DIR, "artifacts");
export const OSCAL_DIR = path.resolve(process.env.RMF_OSCAL_DIR ?? path.join(APP_ROOT, "data", "oscal"));

const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT,
  email_reminders INTEGER NOT NULL DEFAULT 1,
  last_login_ip TEXT,
  last_login_method TEXT,
  failed_since_success INTEGER NOT NULL DEFAULT 0,
  last_failed_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  last_seen_at TEXT,
  user_agent TEXT,
  ip TEXT,
  login_notice TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER,
  username TEXT,
  system_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  prev_hash TEXT,
  hash TEXT
);
CREATE INDEX IF NOT EXISTS audit_system ON audit_log(system_id, at);

-- 800-53 catalog (loaded from OSCAL)
CREATE TABLE IF NOT EXISTS catalog_meta (rev TEXT PRIMARY KEY, title TEXT, version TEXT, last_modified TEXT, loaded_at TEXT, source TEXT);
CREATE TABLE IF NOT EXISTS control_families (id TEXT PRIMARY KEY, title TEXT NOT NULL, sort INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS controls (
  id TEXT PRIMARY KEY,                 -- rev5: ac-2.1 · rev4: r4_ac-2.1
  rev TEXT NOT NULL DEFAULT 'rev5',
  family_id TEXT NOT NULL,
  parent_id TEXT,                      -- base control for enhancements
  label TEXT NOT NULL,                 -- AC-2(1)
  title TEXT NOT NULL,
  sort_id TEXT NOT NULL,
  statement TEXT NOT NULL DEFAULT '',  -- JSON tree of statement items
  guidance TEXT NOT NULL DEFAULT '',
  params TEXT NOT NULL DEFAULT '[]',   -- JSON
  objectives TEXT NOT NULL DEFAULT '[]', -- JSON flat list of 800-53A objectives
  methods TEXT NOT NULL DEFAULT '[]',  -- JSON examine/interview/test objects
  related TEXT NOT NULL DEFAULT '[]',
  withdrawn INTEGER NOT NULL DEFAULT 0,
  withdrawn_to TEXT,
  impl_level TEXT,
  base_low INTEGER NOT NULL DEFAULT 0,
  base_moderate INTEGER NOT NULL DEFAULT 0,
  base_high INTEGER NOT NULL DEFAULT 0,
  base_privacy INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS controls_family ON controls(rev, family_id, sort_id);

-- FIPS 199 / SP 800-60 information types
CREATE TABLE IF NOT EXISTS info_types (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT,
  conf TEXT NOT NULL, integ TEXT NOT NULL, avail TEXT NOT NULL,
  custom INTEGER NOT NULL DEFAULT 0,
  retired INTEGER NOT NULL DEFAULT 0,
  source TEXT
);

-- Systems (authorization boundaries)
CREATE TABLE IF NOT EXISTS systems (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  acronym TEXT,
  description TEXT NOT NULL DEFAULT '',
  mission TEXT NOT NULL DEFAULT '',
  system_type TEXT NOT NULL DEFAULT 'Major Application',
  lifecycle TEXT NOT NULL DEFAULT 'Development',
  environment TEXT NOT NULL DEFAULT '',
  boundary TEXT NOT NULL DEFAULT '',
  interconnections TEXT NOT NULL DEFAULT '',
  users_description TEXT NOT NULL DEFAULT '',
  is_ccp INTEGER NOT NULL DEFAULT 0,
  privacy_pii INTEGER NOT NULL DEFAULT 0,
  control_rev TEXT NOT NULL DEFAULT 'rev5',      -- rev4 | rev5
  current_step TEXT NOT NULL DEFAULT 'prepare',
  conf TEXT, integ TEXT, avail TEXT,
  categorization_justification TEXT NOT NULL DEFAULT '',
  categorization_status TEXT NOT NULL DEFAULT 'draft',
  baseline TEXT,
  include_privacy INTEGER NOT NULL DEFAULT 0,
  conmon_strategy TEXT NOT NULL DEFAULT '',
  ato_status TEXT NOT NULL DEFAULT 'Not Authorized',
  ato_date TEXT,
  ato_expiration TEXT,
  registered_at TEXT,
  disposed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  org_unit_id INTEGER                             -- v30: organization unit (roles granted on it and its parents apply)
);

CREATE TABLE IF NOT EXISTS org_units (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES org_units(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS org_roles (
  org_unit_id INTEGER NOT NULL REFERENCES org_units(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  granted_by INTEGER, granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL DEFAULT 'manual',          -- v31: manual | sso (granted by an identity-provider group)
  PRIMARY KEY (org_unit_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS system_roles (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',          -- manual | sso (granted by an identity-provider group)
  PRIMARY KEY (system_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS system_info_types (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  info_type_id INTEGER NOT NULL REFERENCES info_types(id),
  conf TEXT NOT NULL, integ TEXT NOT NULL, avail TEXT NOT NULL,
  justification TEXT NOT NULL DEFAULT '',
  UNIQUE (system_id, info_type_id)
);

-- 800-37 task tracking (org-level tasks use system_id = 0)
CREATE TABLE IF NOT EXISTS task_status (
  system_id INTEGER NOT NULL,
  task_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Not Started',
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (system_id, task_id)
);

CREATE TABLE IF NOT EXISTS system_controls (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  control_id TEXT NOT NULL REFERENCES controls(id),
  origin TEXT NOT NULL DEFAULT 'baseline',          -- baseline | added | overlay
  included INTEGER NOT NULL DEFAULT 1,              -- 0 = tailored out
  tailoring_justification TEXT NOT NULL DEFAULT '',
  control_type TEXT NOT NULL DEFAULT 'System-Specific', -- System-Specific | Hybrid | Common (inherited)
  inherited_from INTEGER REFERENCES systems(id),
  offered_as_common INTEGER NOT NULL DEFAULT 0,     -- for CCP systems
  impl_status TEXT NOT NULL DEFAULT 'Planned',
  impl_statement TEXT NOT NULL DEFAULT '',
  responsible_role TEXT NOT NULL DEFAULT '',
  param_values TEXT NOT NULL DEFAULT '{}',
  planned_date TEXT,
  assess_status TEXT NOT NULL DEFAULT 'Not Assessed',
  last_assessed TEXT,
  assess_frequency_days INTEGER NOT NULL DEFAULT 365,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- v28: inherited from an external (cloud) provider, from its customer responsibility matrix
  provider_id INTEGER, provider_statement TEXT NOT NULL DEFAULT '', customer_responsibility TEXT NOT NULL DEFAULT '',
  reassess_change_id INTEGER,                       -- v29: changed by this change; reassess (cleared by a new result)
  PRIMARY KEY (system_id, control_id)
);

CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Initial',       -- Initial | Annual | Continuous Monitoring | Change-Driven
  status TEXT NOT NULL DEFAULT 'Planned',     -- Planned | In Progress | Complete
  assessor_id INTEGER REFERENCES users(id),
  independent INTEGER NOT NULL DEFAULT 1,
  start_date TEXT, end_date TEXT,
  scope TEXT NOT NULL DEFAULT '',
  methodology TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  control_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS assessment_results (
  id INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  control_id TEXT NOT NULL,
  objective_id TEXT NOT NULL DEFAULT '',       -- '' = whole control
  result TEXT NOT NULL,                        -- Satisfied | Other Than Satisfied | Not Applicable
  methods TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  finding TEXT NOT NULL DEFAULT '',
  severity TEXT,
  assessed_by INTEGER,
  assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (assessment_id, control_id, objective_id)
);

CREATE TABLE IF NOT EXISTS poam_items (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  control_id TEXT,
  assessment_id INTEGER,
  weakness TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'Assessment',
  severity TEXT NOT NULL DEFAULT 'Moderate',  -- Very Low .. Very High
  likelihood TEXT, impact TEXT,
  status TEXT NOT NULL DEFAULT 'Open',        -- Open | Ongoing | Risk Accepted | Completed | Closed
  poc TEXT NOT NULL DEFAULT '',
  resources TEXT NOT NULL DEFAULT '',
  scheduled_completion TEXT,
  remediation_plan TEXT NOT NULL DEFAULT '',
  risk_acceptance TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS evidence_requests (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  assessment_id INTEGER REFERENCES assessments(id) ON DELETE SET NULL,
  control_id TEXT,
  title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  assignee_id INTEGER, requested_by INTEGER, due_date TEXT,
  status TEXT NOT NULL DEFAULT 'Open',          -- Open | Submitted | Accepted | Returned | Cancelled
  response TEXT NOT NULL DEFAULT '', responded_by INTEGER, responded_at TEXT,
  reviewed_by INTEGER, reviewed_at TEXT, review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,                        -- control | poam | evidence | assessment (a framework profile assessment)
  ref TEXT NOT NULL,                           -- control ID, POA&M item ID or evidence request ID
  parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,   -- NULL for the first comment of a thread
  author_id INTEGER, body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT, deleted_by INTEGER,         -- the text is kept for the record but hidden
  resolved_at TEXT, resolved_by INTEGER        -- thread roots only
);
CREATE INDEX IF NOT EXISTS comments_record ON comments(system_id, entity, ref);
CREATE TABLE IF NOT EXISTS comment_mentions (
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seen_at TEXT,
  PRIMARY KEY (comment_id, user_id)
);
CREATE TABLE IF NOT EXISTS registrations (
  system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  classification TEXT NOT NULL DEFAULT '', networks TEXT NOT NULL DEFAULT '[]',   -- JSON array
  nss INTEGER NOT NULL DEFAULT 0, fisma_reportable INTEGER NOT NULL DEFAULT 1, mission_criticality TEXT NOT NULL DEFAULT '',
  hva INTEGER NOT NULL DEFAULT 0, hva_id TEXT NOT NULL DEFAULT '',
  cloud_model TEXT NOT NULL DEFAULT '', cloud_level TEXT NOT NULL DEFAULT '', cloud_provider TEXT NOT NULL DEFAULT '',
  cssp_provider TEXT NOT NULL DEFAULT '', cssp_signed TEXT, cssp_expires TEXT,
  connection_approval TEXT NOT NULL DEFAULT '', connection_ref TEXT NOT NULL DEFAULT '', connection_expires TEXT, -- DISN ATC or IATC, SNAP or SGS number
  operated_by TEXT NOT NULL DEFAULT '',        -- Agency | Contractor (FISMA inventory)
  dod_component TEXT NOT NULL DEFAULT '', ditpr_id TEXT NOT NULL DEFAULT '', inventory_id TEXT NOT NULL DEFAULT '',
  updated_at TEXT, updated_by INTEGER
);
-- Organization policy and procedure library behind each family's -1 control.
CREATE TABLE IF NOT EXISTS policy_docs (
  id INTEGER PRIMARY KEY,
  family TEXT NOT NULL,                        -- control family ID, e.g. ac
  kind TEXT NOT NULL DEFAULT 'Policy',         -- Policy | Procedure | Policy and procedures
  title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Draft',   -- Draft | Approved | Retired
  owner TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', approved_by TEXT NOT NULL DEFAULT '',
  approved_date TEXT, last_review TEXT, review_months INTEGER NOT NULL DEFAULT 12,
  location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  filename TEXT, stored_name TEXT, sha256 TEXT, size INTEGER,
  updated_by INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS policy_reviews (
  id INTEGER PRIMARY KEY,
  doc_id INTEGER NOT NULL REFERENCES policy_docs(id) ON DELETE CASCADE,
  reviewed_on TEXT NOT NULL, outcome TEXT NOT NULL, version TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- RMF schedule (ATO timeline) for the current authorization cycle.
CREATE TABLE IF NOT EXISTS schedules (
  system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  cycle_start TEXT, updated_by INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS schedule_milestones (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  key TEXT NOT NULL,                            -- standard key (categorized, ssp, ...) or custom-...
  title TEXT NOT NULL, planned TEXT, baseline TEXT, actual TEXT, notes TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (system_id, key)
);
-- Access requests (DD Form 2875 / SAAR style): supervisor, then system approver; approval grants the role.
CREATE TABLE IF NOT EXISTS access_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  role TEXT NOT NULL, justification TEXT NOT NULL,
  supervisor_id INTEGER, rob_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending supervisor',   -- Pending supervisor | Pending approval | Approved | Denied | Withdrawn
  supervisor_decided_by INTEGER, supervisor_decided_at TEXT, supervisor_note TEXT NOT NULL DEFAULT '',
  approver_id INTEGER, approved_at TEXT, approver_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- CISA Known Exploited Vulnerabilities catalog (BOD 22-01), replaced whole on each import.
CREATE TABLE IF NOT EXISTS kev_catalog (
  cve TEXT PRIMARY KEY, vendor TEXT NOT NULL DEFAULT '', product TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
  added TEXT NOT NULL, due TEXT NOT NULL, action TEXT NOT NULL DEFAULT '', ransomware INTEGER NOT NULL DEFAULT 0
);
-- Personal access tokens for the API; only a SHA-256 of each token is kept.
CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, prefix TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, scope TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL,
  last_used_at TEXT, last_used_ip TEXT, revoked_at TEXT, revoked_by INTEGER
);
-- Saved organization metrics, for comparing periods.
CREATE TABLE IF NOT EXISTS metrics_snapshots (
  id INTEGER PRIMARY KEY, unit_id INTEGER, fisma_only INTEGER NOT NULL DEFAULT 0, label TEXT NOT NULL DEFAULT '',
  user_id INTEGER, taken_at TEXT NOT NULL DEFAULT (datetime('now')), data TEXT NOT NULL
);
-- Unified cybersecurity integration layer: connectors, runs, assets, identities, observations, findings, evidence refs.
CREATE TABLE IF NOT EXISTS integ_connectors (
  id INTEGER PRIMARY KEY, product TEXT NOT NULL, impl TEXT NOT NULL, name TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1, schedule_minutes INTEGER, system_id INTEGER, environment TEXT NOT NULL DEFAULT 'default', marking TEXT NOT NULL DEFAULT '',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_attempt_at TEXT, last_success_at TEXT, last_error TEXT, cursor TEXT
);
CREATE TABLE IF NOT EXISTS integ_runs (
  id INTEGER PRIMARY KEY, connector_id INTEGER NOT NULL REFERENCES integ_connectors(id) ON DELETE CASCADE, kind TEXT NOT NULL, status TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT, label TEXT NOT NULL DEFAULT '', file_name TEXT, file_sha256 TEXT,
  counts TEXT NOT NULL DEFAULT '{}', messages TEXT NOT NULL DEFAULT '[]', triggered_by INTEGER, format TEXT
);
CREATE TABLE IF NOT EXISTS integ_assets (
  id INTEGER PRIMARY KEY, system_id INTEGER, environment TEXT NOT NULL DEFAULT 'default', kind TEXT NOT NULL DEFAULT 'host', name TEXT NOT NULL,
  hostname TEXT, fqdn TEXT, ip TEXT, mac TEXT, os TEXT, app_id TEXT, ports TEXT, owner_id INTEGER,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, review INTEGER NOT NULL DEFAULT 0, match_note TEXT, merged_into INTEGER
);
CREATE TABLE IF NOT EXISTS integ_asset_ids (
  asset_id INTEGER NOT NULL REFERENCES integ_assets(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, environment TEXT NOT NULL,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, PRIMARY KEY (kind, value, environment, asset_id)
);
CREATE TABLE IF NOT EXISTS integ_identities (
  id INTEGER PRIMARY KEY, account TEXT NOT NULL, domain TEXT NOT NULL DEFAULT '', upn TEXT, environment TEXT NOT NULL DEFAULT 'default',
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, UNIQUE (account, domain, environment)
);
CREATE TABLE IF NOT EXISTS integ_findings (
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, fkey TEXT NOT NULL UNIQUE, title TEXT NOT NULL, asset_id INTEGER, identity_id INTEGER, system_id INTEGER,
  severity TEXT, cves TEXT NOT NULL DEFAULT '[]', cwes TEXT NOT NULL DEFAULT '[]', stig_rule TEXT, kev INTEGER NOT NULL DEFAULT 0, exploit INTEGER,
  status TEXT NOT NULL DEFAULT 'Open', status_note TEXT, first_seen TEXT NOT NULL, last_seen TEXT, owner_id INTEGER, due_date TEXT,
  exception_note TEXT, exception_until TEXT, exception_by_id INTEGER, verified_at TEXT, verified_by INTEGER,
  risk INTEGER, risk_why TEXT NOT NULL DEFAULT '[]', corr_why TEXT NOT NULL DEFAULT '', review INTEGER NOT NULL DEFAULT 0, marking TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS integ_findings_asset ON integ_findings(asset_id);
CREATE TABLE IF NOT EXISTS integ_obs (
  id INTEGER PRIMARY KEY, okey TEXT NOT NULL UNIQUE, finding_id INTEGER NOT NULL REFERENCES integ_findings(id) ON DELETE CASCADE,
  connector_id INTEGER, run_id INTEGER, product TEXT NOT NULL, family TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', source_id TEXT NOT NULL, source_ref TEXT,
  asset_id INTEGER, scope TEXT NOT NULL DEFAULT '', type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  severity_orig TEXT, severity TEXT, cvss REAL, cvss_version TEXT, cves TEXT NOT NULL DEFAULT '[]', cwes TEXT NOT NULL DEFAULT '[]',
  stig_rule TEXT, stig_vuln_id TEXT, ccis TEXT NOT NULL DEFAULT '[]', controls TEXT NOT NULL DEFAULT '[]', plugin_id TEXT, port INTEGER, protocol TEXT, exploit INTEGER,
  detected_at TEXT, observed_at TEXT, ingested_at TEXT NOT NULL, first_seen TEXT, last_seen TEXT, status_orig TEXT, state TEXT NOT NULL,
  remediation TEXT, provenance TEXT NOT NULL, confidence TEXT NOT NULL, review INTEGER NOT NULL DEFAULT 0, marking TEXT NOT NULL DEFAULT '', raw TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS integ_obs_finding ON integ_obs(finding_id);
CREATE INDEX IF NOT EXISTS integ_obs_asset ON integ_obs(asset_id, family, state);
-- References to large artifacts (packet captures, memory and disk images); the files themselves stay in controlled storage.
CREATE TABLE IF NOT EXISTS integ_evidence (
  id INTEGER PRIMARY KEY, system_id INTEGER, kind TEXT NOT NULL, name TEXT NOT NULL, location TEXT NOT NULL, sha256 TEXT, size_bytes INTEGER,
  marking TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS external_providers (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,                          -- e.g. AWS GovCloud (US)
  authorization TEXT NOT NULL DEFAULT '',      -- e.g. FedRAMP High P-ATO; DoD IL5 PA
  crm_filename TEXT NOT NULL DEFAULT '', crm_sha256 TEXT NOT NULL DEFAULT '',
  imported_by INTEGER, imported_at TEXT
);
-- FedRAMP Marketplace data (data.json), loaded whole by an administrator or the daily download: certification status of
-- cloud service offerings, to check the providers systems inherit from.
CREATE TABLE IF NOT EXISTS fedramp_marketplace (
  id TEXT PRIMARY KEY,                         -- FedRAMP package ID
  csp TEXT NOT NULL DEFAULT '', cso TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', impact TEXT NOT NULL DEFAULT '',
  auth_type TEXT NOT NULL DEFAULT '', auth_date TEXT, annual_assessment TEXT NOT NULL DEFAULT '', assessor TEXT NOT NULL DEFAULT '',
  service_models TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS sbom_documents (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL,
  filename TEXT NOT NULL, sha256 TEXT NOT NULL,
  format TEXT NOT NULL, spec_version TEXT NOT NULL DEFAULT '', serial TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT '', authors TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '',
  packages INTEGER NOT NULL DEFAULT 0, quality TEXT NOT NULL DEFAULT '{}',
  imported_by INTEGER, imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (system_id, sha256)
);
CREATE TABLE IF NOT EXISTS sbom_packages (
  id INTEGER PRIMARY KEY,
  sbom_id INTEGER NOT NULL REFERENCES sbom_documents(id) ON DELETE CASCADE,
  ref TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, version TEXT NOT NULL DEFAULT '', supplier TEXT NOT NULL DEFAULT '',
  purl TEXT NOT NULL DEFAULT '', cpe TEXT NOT NULL DEFAULT '', licenses TEXT NOT NULL DEFAULT '', hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sbom_packages_doc ON sbom_packages(sbom_id);
CREATE TABLE IF NOT EXISTS sbom_vulns (
  id INTEGER PRIMARY KEY,
  sbom_id INTEGER NOT NULL REFERENCES sbom_documents(id) ON DELETE CASCADE,
  vuln_id TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', severity TEXT NOT NULL DEFAULT 'unknown', state TEXT NOT NULL DEFAULT 'in_triage',
  affects TEXT NOT NULL DEFAULT '[]', detail TEXT NOT NULL DEFAULT '',
  poam_id INTEGER REFERENCES poam_items(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL, products TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '',
  criticality TEXT NOT NULL DEFAULT 'Moderate',
  last_assessed TEXT, result TEXT NOT NULL DEFAULT 'Not assessed',
  attestation_artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contingency_profiles (
  system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  plan_artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  plan_version TEXT NOT NULL DEFAULT '', plan_approved_on TEXT,
  alt_storage TEXT NOT NULL DEFAULT '', alt_processing TEXT NOT NULL DEFAULT '', telecom TEXT NOT NULL DEFAULT '',
  backup_frequency TEXT NOT NULL DEFAULT '', backup_location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contingency_functions (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 1,
  mtd_hours REAL, rto_hours REAL, rpo_hours REAL,  -- maximum tolerable downtime, recovery time and recovery point objectives
  dependencies TEXT NOT NULL DEFAULT '', procedure TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS contingency_tests (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  test_date TEXT NOT NULL, kind TEXT NOT NULL, scenario TEXT NOT NULL DEFAULT '', participants TEXT NOT NULL DEFAULT '',
  result TEXT,                                 -- Met | Partially met | Not met; NULL when nothing was measured
  findings TEXT NOT NULL DEFAULT '',
  outcomes TEXT NOT NULL DEFAULT '[]',         -- JSON per function: recovery and data loss against RTO/RPO
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  review_event_id INTEGER, poam_ids TEXT NOT NULL DEFAULT '[]',
  recorded_by INTEGER, recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category INTEGER NOT NULL,                   -- DoD CAT 0-9
  impact TEXT NOT NULL DEFAULT 'Moderate',     -- Low | Moderate | High
  pii INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'Detected',      -- Detected | Analyzing | Contained | Eradicated | Recovered | Closed
  detected_at TEXT NOT NULL,                   -- ISO, when the organization detected it
  reported_at TEXT, report_to TEXT NOT NULL DEFAULT '', report_ref TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  affected TEXT NOT NULL DEFAULT '',           -- hosts, accounts, data
  root_cause TEXT NOT NULL DEFAULT '', lessons TEXT NOT NULL DEFAULT '',
  affected_controls TEXT NOT NULL DEFAULT '',
  poam_id INTEGER REFERENCES poam_items(id) ON DELETE SET NULL,
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_by INTEGER, closed_at TEXT
);
CREATE TABLE IF NOT EXISTS pentests (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Penetration test', -- Penetration test | Red team exercise (CA-8, CA-8(2))
  team TEXT NOT NULL DEFAULT '',
  independent INTEGER NOT NULL DEFAULT 0,      -- an independent agent or team (CA-8(1))
  scope TEXT NOT NULL DEFAULT '',
  roe_approved_by TEXT NOT NULL DEFAULT '', roe_approved_on TEXT, -- rules of engagement
  start_on TEXT, end_on TEXT, report_on TEXT,
  status TEXT NOT NULL DEFAULT 'Planned',      -- Planned | In progress | Reported | Closed
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS pentest_findings (
  id INTEGER PRIMARY KEY,
  pentest_id INTEGER NOT NULL REFERENCES pentests(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Moderate',   -- Low | Moderate | High | Critical
  affected TEXT NOT NULL DEFAULT '', controls TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '', recommendation TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Open',         -- Open | Remediated | Risk accepted | False positive
  resolution TEXT NOT NULL DEFAULT '',
  poam_id INTEGER REFERENCES poam_items(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_pentests_system_id ON pentests(system_id);
CREATE INDEX IF NOT EXISTS ix_pentest_findings_pentest_id ON pentest_findings(pentest_id);
CREATE TABLE IF NOT EXISTS ir_exercises (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  exercise_date TEXT NOT NULL,
  kind TEXT NOT NULL,                          -- Tabletop exercise | Walk-through or checklist | Simulation | Functional exercise | Full-scale exercise
  scenario TEXT NOT NULL DEFAULT '', participants TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL,                        -- Effective | Effective with gaps | Not effective
  coordinated INTEGER NOT NULL DEFAULT 0,      -- coordinated with the related plans (IR-3(2))
  findings TEXT NOT NULL DEFAULT '',
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  review_event_id INTEGER, poam_id INTEGER REFERENCES poam_items(id) ON DELETE SET NULL,
  recorded_by INTEGER, recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ir_exercises_system_id ON ir_exercises(system_id);
CREATE TABLE IF NOT EXISTS incident_events (
  id INTEGER PRIMARY KEY,
  incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER, kind TEXT NOT NULL,         -- Stage | Note | Report | Update
  text TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS conmon_snapshots (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  month TEXT NOT NULL,                         -- YYYY-MM; refreshed during the month, so it holds the month-end posture
  posture TEXT NOT NULL,                       -- JSON
  taken_at TEXT NOT NULL,
  PRIMARY KEY (system_id, month)
);
CREATE TABLE IF NOT EXISTS conmon_reports (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  posture TEXT NOT NULL, activity TEXT NOT NULL, -- JSON, frozen at submission
  summary TEXT NOT NULL DEFAULT '',
  submitted_by INTEGER NOT NULL, submitted_at TEXT NOT NULL,
  acknowledged_by INTEGER, acknowledged_at TEXT, ack_note TEXT NOT NULL DEFAULT '',
  UNIQUE (system_id, month)
);
CREATE TABLE IF NOT EXISTS poam_closures (
  id INTEGER PRIMARY KEY,
  poam_id INTEGER NOT NULL REFERENCES poam_items(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  to_status TEXT NOT NULL,                     -- Completed | Closed
  justification TEXT NOT NULL,
  requested_by INTEGER NOT NULL, requested_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'Pending',      -- Pending | Approved | Rejected | Withdrawn
  decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS poam_closures_pending ON poam_closures(status, system_id);

CREATE TABLE IF NOT EXISTS poam_milestones (
  id INTEGER PRIMARY KEY,
  poam_id INTEGER NOT NULL REFERENCES poam_items(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'Pending',
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS artifacts (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  control_id TEXT,
  poam_id INTEGER,
  assessment_id INTEGER,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Evidence',
  filename TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  uploaded_by INTEGER,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT
);

-- Approval workflows (categorization, SSP, SAP, authorization package)
CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'In Review',    -- In Review | Approved | Returned | Cancelled
  submitted_by INTEGER,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  ref_id INTEGER
);
CREATE TABLE IF NOT EXISTS workflow_events (
  id INTEGER PRIMARY KEY,
  workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  stage INTEGER NOT NULL,
  role TEXT,
  action TEXT NOT NULL,          -- Submitted | Approved | Returned | Cancelled
  user_id INTEGER,
  comment TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS authorizations (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  decision TEXT NOT NULL,        -- ATO | ATO with Conditions | IATT | DATO
  risk_level TEXT NOT NULL,
  decision_date TEXT NOT NULL,
  termination_date TEXT,
  conditions TEXT NOT NULL DEFAULT '',
  rationale TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  workflow_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS risk_assessments (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL,            -- 0 = organization-level
  title TEXT NOT NULL,
  threat TEXT NOT NULL DEFAULT '',
  vulnerability TEXT NOT NULL DEFAULT '',
  likelihood TEXT NOT NULL DEFAULT 'Moderate',
  impact TEXT NOT NULL DEFAULT 'Moderate',
  risk TEXT NOT NULL DEFAULT 'Moderate',
  response TEXT NOT NULL DEFAULT 'Mitigate',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- v27 risk register (RA-3, PM-28): SP 800-30 threat source type, ownership, residual risk after response, AO acceptance
  threat_type TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Open',
  response_plan TEXT NOT NULL DEFAULT '', controls TEXT NOT NULL DEFAULT '', poam_id INTEGER,
  residual_likelihood TEXT, residual_impact TEXT, residual TEXT,
  acceptance_rationale TEXT NOT NULL DEFAULT '', accepted_by INTEGER, accepted_at TEXT, acceptance_expires TEXT,
  reviewed_at TEXT, created_by INTEGER, updated_at TEXT
);

CREATE TABLE IF NOT EXISTS change_requests (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  security_impact TEXT NOT NULL DEFAULT 'Not Analyzed', -- Not Analyzed | None | Low | Moderate | High
  analysis TEXT NOT NULL DEFAULT '',
  affected_controls TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Proposed',             -- Proposed | Approved | Implemented | Rejected
  reauth_required INTEGER NOT NULL DEFAULT 0,
  requested_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- v29 change control (CM-3, CM-4): Proposed | Analyzed | Approved | Rejected | Implemented | Verified
  emergency INTEGER NOT NULL DEFAULT 0, analyzed_by INTEGER, analyzed_at TEXT, decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '',
  implemented_by INTEGER, implemented_at TEXT, verified_by INTEGER, verified_at TEXT
);

-- A.U.D.I.T. organization status snapshots (personnel access/training evidence)
CREATE TABLE IF NOT EXISTS audit_imports (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  audit_system_id TEXT NOT NULL,
  audit_system_name TEXT NOT NULL,
  organization TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  app_version TEXT NOT NULL DEFAULT '',
  rule_set TEXT NOT NULL DEFAULT '',
  sha256 TEXT NOT NULL,
  encrypted INTEGER NOT NULL DEFAULT 0,
  users_total INTEGER NOT NULL,
  users_active INTEGER NOT NULL,
  users_compliant INTEGER NOT NULL,
  imported_by INTEGER,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  payload TEXT NOT NULL,
  UNIQUE (system_id, sha256)
);

-- DISA STIG checklists (.ckl / .cklb). One row per host per STIG benchmark per import.
CREATE TABLE IF NOT EXISTS stig_checklists (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL,
  host_name TEXT NOT NULL DEFAULT '',
  host_ip TEXT NOT NULL DEFAULT '',
  host_fqdn TEXT NOT NULL DEFAULT '',
  host_role TEXT NOT NULL DEFAULT '',
  stig_id TEXT NOT NULL,
  stig_title TEXT NOT NULL,
  stig_version TEXT NOT NULL DEFAULT '',
  stig_release TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL,
  filename TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  open_cat1 INTEGER NOT NULL DEFAULT 0, open_cat2 INTEGER NOT NULL DEFAULT 0, open_cat3 INTEGER NOT NULL DEFAULT 0,
  naf INTEGER NOT NULL DEFAULT 0, na INTEGER NOT NULL DEFAULT 0, not_reviewed INTEGER NOT NULL DEFAULT 0,
  superseded INTEGER NOT NULL DEFAULT 0,
  imported_by INTEGER,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (system_id, sha256, stig_id)
);
CREATE INDEX IF NOT EXISTS stig_cl_system ON stig_checklists(system_id, superseded);
CREATE TABLE IF NOT EXISTS stig_findings (
  id INTEGER PRIMARY KEY,
  checklist_id INTEGER NOT NULL REFERENCES stig_checklists(id) ON DELETE CASCADE,
  vuln_id TEXT NOT NULL,
  rule_id TEXT NOT NULL DEFAULT '',
  rule_ver TEXT NOT NULL DEFAULT '',
  rule_title TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL,
  severity_override TEXT NOT NULL DEFAULT '',
  severity_justification TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  finding_details TEXT NOT NULL DEFAULT '',
  comments TEXT NOT NULL DEFAULT '',
  fix_text TEXT NOT NULL DEFAULT '',
  ccis TEXT NOT NULL DEFAULT '[]',
  controls TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS stig_f_cl ON stig_findings(checklist_id, status);

-- ACAS / Nessus vulnerability scans. Hosts are matched across scans by host_key; the newest scan of a host is current.
CREATE TABLE IF NOT EXISTS scan_imports (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  scanner TEXT NOT NULL DEFAULT 'Nessus',
  report_name TEXT NOT NULL DEFAULT '',
  policy_name TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  hosts INTEGER NOT NULL DEFAULT 0,
  imported_by INTEGER,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (system_id, sha256)
);
CREATE TABLE IF NOT EXISTS scan_hosts (
  id INTEGER PRIMARY KEY,
  import_id INTEGER NOT NULL REFERENCES scan_imports(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL,
  host_key TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', fqdn TEXT NOT NULL DEFAULT '', netbios TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '',
  credentialed INTEGER NOT NULL DEFAULT 0,
  scan_start TEXT, scan_end TEXT,
  crit INTEGER NOT NULL DEFAULT 0, high INTEGER NOT NULL DEFAULT 0, med INTEGER NOT NULL DEFAULT 0, low INTEGER NOT NULL DEFAULT 0,
  superseded INTEGER NOT NULL DEFAULT 0,
  ports TEXT                          -- JSON [{port, protocol, service}] seen by any plugin; NULL for scans imported before PPSM support
);
CREATE INDEX IF NOT EXISTS scan_h_sys ON scan_hosts(system_id, superseded, host_key);
CREATE TABLE IF NOT EXISTS scan_findings (
  id INTEGER PRIMARY KEY,
  host_id INTEGER NOT NULL REFERENCES scan_hosts(id) ON DELETE CASCADE,
  plugin_id INTEGER NOT NULL,
  plugin_name TEXT NOT NULL DEFAULT '',
  family TEXT NOT NULL DEFAULT '',
  severity INTEGER NOT NULL,          -- Nessus 1 Low .. 4 Critical
  cat TEXT NOT NULL,                  -- high = CAT I, medium = CAT II, low = CAT III
  port INTEGER NOT NULL DEFAULT 0, protocol TEXT NOT NULL DEFAULT '', service TEXT NOT NULL DEFAULT '',
  cves TEXT NOT NULL DEFAULT '[]', iavm TEXT NOT NULL DEFAULT '[]',
  cvss3 REAL, vpr REAL, exploit INTEGER NOT NULL DEFAULT 0,
  synopsis TEXT NOT NULL DEFAULT '', solution TEXT NOT NULL DEFAULT '', output TEXT NOT NULL DEFAULT '',
  patch_published TEXT NOT NULL DEFAULT '',
  first_seen TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS scan_f_host ON scan_findings(host_id, plugin_id);

-- Ports, Protocols, and Services Management (DoDI 8551.01) registry. port_low..port_high is 0..0 for protocols without ports.
CREATE TABLE IF NOT EXISTS ppsm_entries (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  port_low INTEGER NOT NULL DEFAULT 0, port_high INTEGER NOT NULL DEFAULT 0,
  protocol TEXT NOT NULL,
  service TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'Inbound',   -- Inbound | Outbound | Bidirectional
  boundary TEXT NOT NULL DEFAULT '',
  remote TEXT NOT NULL DEFAULT '',             -- the other end: networks, systems or CSP
  hosts TEXT NOT NULL DEFAULT '',              -- hosts it applies to; blank = all
  purpose TEXT NOT NULL DEFAULT '',
  data_type TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL DEFAULT 'Unclassified',
  cal TEXT NOT NULL DEFAULT 'Not checked',     -- PPSM CAL color at this boundary
  registration TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Registered',   -- Registered | Pending review | Removed
  source TEXT NOT NULL DEFAULT 'Manual',
  updated_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ppsm_sys ON ppsm_entries(system_id, protocol, port_low);

CREATE TABLE IF NOT EXISTS components (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Hardware',  -- Hardware | Software | Service | Interconnection
  vendor TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  ip_or_fqdn TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  -- Hardware/software baseline (CM-8) and end of support (SA-22)
  component_type TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '', serial TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT '', approval_date TEXT,
  eol_date TEXT, extended_eol_date TEXT, eol_source TEXT NOT NULL DEFAULT '', support_note TEXT NOT NULL DEFAULT '',
  software_type TEXT NOT NULL DEFAULT '', license TEXT NOT NULL DEFAULT '',
  public_facing INTEGER NOT NULL DEFAULT 0, virtual_asset INTEGER NOT NULL DEFAULT 0, critical_asset INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'Manual',
  updated_at TEXT
);

-- Privacy threshold analysis and privacy impact assessment, one current record per system. List fields hold JSON arrays.
CREATE TABLE IF NOT EXISTS privacy_assessments (
  system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'Draft',        -- Draft | Submitted | Approved
  collects_pii TEXT NOT NULL DEFAULT '',       -- '' | Yes | No
  subjects TEXT NOT NULL DEFAULT '[]', categories TEXT NOT NULL DEFAULT '[]', other_pii TEXT NOT NULL DEFAULT '', record_count TEXT NOT NULL DEFAULT '',
  ssn_justification TEXT NOT NULL DEFAULT '',
  retrieved_by_id TEXT NOT NULL DEFAULT '', sorn_id TEXT NOT NULL DEFAULT '', sorn_citation TEXT NOT NULL DEFAULT '',
  public_collection TEXT NOT NULL DEFAULT '', omb_control TEXT NOT NULL DEFAULT '', omb_expiration TEXT,
  phi TEXT NOT NULL DEFAULT '', retention TEXT NOT NULL DEFAULT '', pas TEXT NOT NULL DEFAULT '',
  pii_impact TEXT NOT NULL DEFAULT '', impact_rationale TEXT NOT NULL DEFAULT '',
  authority TEXT NOT NULL DEFAULT '', purpose TEXT NOT NULL DEFAULT '', uses TEXT NOT NULL DEFAULT '',
  sources TEXT NOT NULL DEFAULT '[]', methods TEXT NOT NULL DEFAULT '[]', sharing TEXT NOT NULL DEFAULT '[]', sharing_detail TEXT NOT NULL DEFAULT '', contractor_clauses TEXT NOT NULL DEFAULT '',
  consent TEXT NOT NULL DEFAULT '', safeguards TEXT NOT NULL DEFAULT '', minimization TEXT NOT NULL DEFAULT '', risks TEXT NOT NULL DEFAULT '', published_url TEXT NOT NULL DEFAULT '',
  submitted_at TEXT, submitted_by INTEGER, approved_at TEXT, approved_by INTEGER, approver_name TEXT NOT NULL DEFAULT '', next_review TEXT, review_note TEXT NOT NULL DEFAULT '',
  updated_by INTEGER, updated_at TEXT
);

-- System interconnections and their agreements (SP 800-47 Rev. 1, CA-3). partner_system_id links a partner tracked in this app.
CREATE TABLE IF NOT EXISTS interconnections (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  partner_system TEXT NOT NULL DEFAULT '', partner_org TEXT NOT NULL DEFAULT '',
  partner_system_id INTEGER REFERENCES systems(id) ON DELETE SET NULL,
  partner_poc TEXT NOT NULL DEFAULT '', partner_ato TEXT NOT NULL DEFAULT 'Unknown', partner_ato_expiration TEXT, partner_impact TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'Bidirectional', method TEXT NOT NULL DEFAULT '', data_types TEXT NOT NULL DEFAULT '', classification TEXT NOT NULL DEFAULT 'Unclassified',
  ports TEXT NOT NULL DEFAULT '', pii_shared INTEGER NOT NULL DEFAULT 0, cds INTEGER NOT NULL DEFAULT 0, security_controls TEXT NOT NULL DEFAULT '',
  cds_product TEXT NOT NULL DEFAULT '', cds_baseline TEXT NOT NULL DEFAULT '', -- the cross-domain solution and whether it is on the NCDSMO Baseline List
  agreement_type TEXT NOT NULL DEFAULT '', agreement_ref TEXT NOT NULL DEFAULT '', artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  signed_date TEXT, expiration_date TEXT, last_review TEXT, local_signatory TEXT NOT NULL DEFAULT '', partner_signatory TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',       -- Planned | Active | Disconnected
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ic_sys ON interconnections(system_id);
CREATE INDEX IF NOT EXISTS ic_partner ON interconnections(partner_system_id);

-- OpenID Connect sign-ins in progress: state, nonce and PKCE verifier, kept ten minutes and used once.
CREATE TABLE IF NOT EXISTS oidc_states (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- eMASS REST API push: CCI → assessment procedure map per system, last test result sent per AP, and a push log.
CREATE TABLE IF NOT EXISTS emass_ap_map (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  cci TEXT NOT NULL, ap TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (system_id, cci)
);
CREATE TABLE IF NOT EXISTS emass_test_sent (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  ap TEXT NOT NULL, hash TEXT NOT NULL, sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (system_id, ap)
);
-- Continuous monitoring (SLCM) defaults sent with each control's implementation plan, and the last plan sent per control.
CREATE TABLE IF NOT EXISTS emass_slcm (
  system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  responsible TEXT NOT NULL DEFAULT '', criticality TEXT NOT NULL DEFAULT '', frequency TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '',
  reporting TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT '', comments TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS emass_control_sent (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  control_id TEXT NOT NULL, hash TEXT NOT NULL, sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (system_id, control_id)
);
CREATE TABLE IF NOT EXISTS emass_push_log (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER, kind TEXT NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
  details TEXT NOT NULL DEFAULT '{}'
);

-- Recurring activities (annual tests, plan reviews, training checks) and each time one was done.
CREATE TABLE IF NOT EXISTS recurring_reviews (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  template_key TEXT,                           -- built-in template, or NULL for a custom activity
  title TEXT NOT NULL,
  control_id TEXT,                             -- bare control ID, e.g. cp-4
  months INTEGER NOT NULL DEFAULT 12,
  owner_role TEXT NOT NULL DEFAULT 'ISSO',
  first_due TEXT,                              -- when it is first due, if never done
  last_done TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS rr_sys ON recurring_reviews(system_id);
CREATE TABLE IF NOT EXISTS review_events (
  id INTEGER PRIMARY KEY,
  review_id INTEGER NOT NULL REFERENCES recurring_reviews(id) ON DELETE CASCADE,
  done_on TEXT NOT NULL,
  outcome TEXT NOT NULL,                       -- Completed | Completed with findings | Not completed
  summary TEXT NOT NULL DEFAULT '',
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  poam_id INTEGER REFERENCES poam_items(id) ON DELETE SET NULL,
  recorded_by INTEGER,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Authorization packages generated, with the SHA-256 of each ZIP for out-of-band verification.
CREATE TABLE IF NOT EXISTS package_log (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, files INTEGER NOT NULL, artifacts INTEGER NOT NULL DEFAULT 0, assessment_id INTEGER
);

-- eMASS export workbooks uploaded for preview before import; kept one day.
CREATE TABLE IF NOT EXISTS emass_file_imports (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL, kind TEXT NOT NULL, filename TEXT NOT NULL, sha256 TEXT NOT NULL, data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- DISA IAVM notices (IAVA/IAVB/IAVT) with compliance dates, imported by an administrator.
CREATE TABLE IF NOT EXISTS account_reviews (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewer_id INTEGER, reviewer TEXT NOT NULL,
  accounts INTEGER NOT NULL, kept INTEGER NOT NULL, disabled INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  lines TEXT NOT NULL                          -- JSON: one line per active account with the decision
);
CREATE TABLE IF NOT EXISTS audit_archives (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  file TEXT NOT NULL,                          -- absolute path of the .json.gz archive
  sha256 TEXT NOT NULL,
  from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, entries INTEGER NOT NULL,
  first_at TEXT NOT NULL, last_at TEXT NOT NULL,
  anchor TEXT NOT NULL, last_hash TEXT,         -- chain hash before the first entry, and of the last entry
  trigger TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS iavm_notices (
  iav TEXT PRIMARY KEY,                        -- e.g. 2026-A-0042
  title TEXT NOT NULL DEFAULT '', released TEXT, compliance TEXT, source TEXT NOT NULL DEFAULT '',
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Reminder email sends, one row per recipient per run.
CREATE TABLE IF NOT EXISTS reminder_log (
  id INTEGER PRIMARY KEY,
  run_at TEXT NOT NULL DEFAULT (datetime('now')),
  trigger TEXT NOT NULL,                       -- Scheduled | Manual
  user_id INTEGER, email TEXT,
  items INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,                        -- Sent | Failed | Nothing due
  error TEXT
);

-- NIST SP 800-171 and CMMC assessments (frameworks.ts). Requirement text, objectives and scoring come from the bundled
-- catalog (data/frameworks); these tables hold only what the organization records.
CREATE TABLE IF NOT EXISTS fw_assessments (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  target TEXT NOT NULL,                        -- cmmc-l1 | cmmc-l2-self | cmmc-l2-c3pao | cmmc-l3 | nist-171r2 | nist-171r3
  name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',              -- CMMC Assessment Scope
  cage_codes TEXT NOT NULL DEFAULT '',
  assessor TEXT NOT NULL DEFAULT '',           -- organization, C3PAO or DCMA DIBCAC, and assessors
  assessment_uid TEXT NOT NULL DEFAULT '',     -- the C3PAO or DIBCAC assessment unique identifier
  ssp_ref TEXT NOT NULL DEFAULT '',            -- name, date and version of the SSP
  status TEXT NOT NULL DEFAULT 'In progress',  -- In progress | Completed
  assessed_on TEXT,
  status_date TEXT,                            -- CMMC Status Date: when the results were submitted to SPRS or eMASS
  outcome TEXT,                                -- at completion: Final | Conditional | None | Not scored
  score INTEGER,
  closeout_on TEXT,                            -- POA&M closeout assessment date
  carried_from INTEGER,                        -- the earlier assessment its results were carried forward from
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS fw_assessments_system ON fw_assessments(system_id);
CREATE TABLE IF NOT EXISTS fw_results (
  assessment_id INTEGER NOT NULL REFERENCES fw_assessments(id) ON DELETE CASCADE,
  req_id TEXT NOT NULL,
  result TEXT,                                 -- MET | NOT MET | N/A
  partial INTEGER NOT NULL DEFAULT 0,          -- the partially effective case of IA.L2-3.5.3 or SC.L2-3.13.11 (3 points)
  objectives TEXT NOT NULL DEFAULT '{}',       -- {"3.1.1[a]": "MET", ...}
  note TEXT NOT NULL DEFAULT '',
  artifact_ids TEXT NOT NULL DEFAULT '[]',
  poam_id INTEGER,
  closed_out INTEGER NOT NULL DEFAULT 0,       -- NOT MET at completion, MET at the POA&M closeout
  carried INTEGER NOT NULL DEFAULT 0,          -- copied from an earlier assessment and not yet confirmed
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (assessment_id, req_id)
);
-- CMMC scoping (32 CFR 170.19): each inventory component's asset category and, for services, how it counts as an
-- External Service Provider.
CREATE TABLE IF NOT EXISTS cmmc_assets (
  component_id INTEGER PRIMARY KEY REFERENCES components(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT '',
  specialized TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',               -- treatment in the SSP, or why an asset is out of scope
  diagram INTEGER NOT NULL DEFAULT 0,          -- shown in the network diagram of the CMMC Assessment Scope
  esp_csp INTEGER NOT NULL DEFAULT 0,
  esp_data TEXT NOT NULL DEFAULT '',           -- CUI | Security Protection Data only | Neither
  esp_fedramp TEXT NOT NULL DEFAULT '',
  esp_crm INTEGER NOT NULL DEFAULT 0,          -- service description and customer responsibility matrix on file
  updated_by INTEGER,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS cmmc_assets_system ON cmmc_assets(system_id);
-- The NIST SP 800-171 system security plan: how each requirement is implemented, and the versions published.
CREATE TABLE IF NOT EXISTS fw_ssp (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  rev TEXT NOT NULL,                           -- r2 | r3
  req_id TEXT NOT NULL,                        -- 3.1.1 (Rev 2) or 03.01.01 (Rev 3)
  status TEXT NOT NULL DEFAULT '',             -- Implemented | Partially implemented | Planned | Not applicable
  statement TEXT NOT NULL DEFAULT '',
  responsible TEXT NOT NULL DEFAULT '',
  provided_by TEXT NOT NULL DEFAULT '',        -- Organization | External service provider | Shared
  provider_id INTEGER,                         -- the service component that provides it
  planned_date TEXT,
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (system_id, rev, req_id)
);
CREATE TABLE IF NOT EXISTS fw_ssp_versions (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  rev TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  published_on TEXT NOT NULL,
  approved_by TEXT NOT NULL DEFAULT '',
  snapshot TEXT NOT NULL,                      -- JSON of the plan as published
  sha256 TEXT NOT NULL,                        -- of the canonical snapshot
  published_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (system_id, rev, version)
);
-- The organization's standard implementation statement for a control (one per control; the id carries the revision),
-- which a system's control can start from. Shown to every user, so it holds nothing particular to one system.
CREATE TABLE IF NOT EXISTS org_statements (
  control_id TEXT PRIMARY KEY,                 -- rev5: ac-2.1, rev4: r4_ac-2.1
  statement TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',               -- where it comes from or when it applies: the policy, the enclave
  updated_by INTEGER,
  updated_at TEXT
);
-- The organization's values for SP 800-53 parameters (policy, or values DoD, CNSSI 1253 or a customer assigns), per
-- catalog revision, which each system's controls can start from.
CREATE TABLE IF NOT EXISTS org_params (
  rev TEXT NOT NULL,                           -- rev5 | rev4
  param_id TEXT NOT NULL,                      -- the catalog's parameter id: ac-02_odp.01 (Rev 5), ac-2_prm_1 (Rev 4)
  value TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (rev, param_id)
);
-- The organization's own values for the SP 800-171 Rev 3 parameters (policy, or values DoD or a customer sets), which a
-- system's plan can start from.
CREATE TABLE IF NOT EXISTS org_odp (
  odp_id TEXT PRIMARY KEY,                     -- A.03.01.01.ODP[01]
  value TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',             -- the policy or memorandum that sets it
  updated_by INTEGER,
  updated_at TEXT
);
-- Values the organization assigns to the SP 800-171 Rev 3 organization-defined parameters (ODPs), per system.
CREATE TABLE IF NOT EXISTS fw_ssp_odp (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  odp_id TEXT NOT NULL,                        -- A.03.01.01.ODP[01], as SP 800-171A Rev 3 numbers it
  value TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (system_id, odp_id)
);
-- Cryptographic inventory: where the system uses cryptography, the algorithms and module, the module's CMVP validation,
-- and the plan to replace quantum-vulnerable public-key algorithms (SC-13, SP 800-171 3.13.11, OMB M-23-02).
CREATE TABLE IF NOT EXISTS crypto_items (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL, -- the inventory component that performs it, if any
  name TEXT NOT NULL,                          -- where it is used: "Portal TLS", "Database encryption"
  use TEXT NOT NULL DEFAULT '',                -- Data in transit | Data at rest | Remote access | Digital signatures | ...
  protects_cui INTEGER NOT NULL DEFAULT 0,     -- protects the confidentiality of CUI (3.13.11)
  algorithms TEXT NOT NULL DEFAULT '',         -- algorithms, key sizes and protocol versions
  module TEXT NOT NULL DEFAULT '',             -- the cryptographic module and version
  vendor TEXT NOT NULL DEFAULT '',
  validation TEXT NOT NULL DEFAULT '',         -- FIPS 140-3 | FIPS 140-2 | NSA-approved | Not validated | Unknown
  cmvp_cert TEXT NOT NULL DEFAULT '',
  cert_status TEXT NOT NULL DEFAULT '',        -- Active | Historical | Revoked ('' = not recorded)
  sunset_date TEXT,
  quantum TEXT NOT NULL DEFAULT '',            -- recorded exposure; '' = read from the algorithms
  pq_plan TEXT NOT NULL DEFAULT '',            -- how quantum-vulnerable algorithms will be replaced
  pq_target TEXT,
  status TEXT NOT NULL DEFAULT 'In use',       -- In use | Planned | Retired
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER,
  updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS crypto_items_system ON crypto_items(system_id);
-- Written appointments of the people who hold security roles on a system (P-1): signed when and by whom, and the letter.
CREATE TABLE IF NOT EXISTS role_appointments (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  signed_on TEXT NOT NULL,
  appointed_by TEXT NOT NULL DEFAULT '',       -- who signed it, with title
  reference TEXT NOT NULL DEFAULT '',          -- memo or order number
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL, -- the signed letter on the Artifacts tab
  expires_on TEXT,                             -- when a fixed-term appointment ends
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (system_id, user_id, role)
);
-- Media sanitization log (MP-6, 3.8.3): what was sanitized or destroyed, how, by whom, who verified it, and where it went.
CREATE TABLE IF NOT EXISTS media_sanitization (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL, -- the inventory component the media came from, if any
  media_type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',        -- make and model
  serial TEXT NOT NULL DEFAULT '',             -- serial or property number
  classification TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL,                        -- Clear | Purge | Destroy (SP 800-88)
  technique TEXT NOT NULL DEFAULT '',
  tool TEXT NOT NULL DEFAULT '',               -- tool and version, or the destruction service
  performed_on TEXT NOT NULL,
  performed_by TEXT NOT NULL DEFAULT '',
  verified_on TEXT,
  verified_by TEXT NOT NULL DEFAULT '',
  verification TEXT NOT NULL DEFAULT '',       -- Full | Sampling
  destination TEXT NOT NULL DEFAULT '',
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL, -- certificate of sanitization or destruction
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS media_sanitization_system ON media_sanitization(system_id);
-- Maintenance log (MA-2, MA-3(2), MA-4, MA-5; SP 800-171 3.7): each maintenance action, who did it under whose approval and escort, and the checks.
CREATE TABLE IF NOT EXISTS maintenance_records (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL,
  performed_on TEXT NOT NULL,
  kind TEXT NOT NULL,                          -- Preventive | Corrective | Diagnostic | Upgrade or patch | Inspection | Other
  mode TEXT NOT NULL,                          -- On site | Nonlocal (remote) | Off site
  description TEXT NOT NULL DEFAULT '',
  performed_by TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  authorized INTEGER NOT NULL DEFAULT 0,       -- on the authorized maintenance list with the required access (MA-5)
  escort TEXT NOT NULL DEFAULT '',             -- who supervised personnel without that access, or monitored the session (MA-5c, 3.7.6)
  approved_by TEXT NOT NULL DEFAULT '',        -- MA-2b; for off-site work, the approval to remove it (MA-2c)
  tools TEXT NOT NULL DEFAULT '',              -- maintenance tools used (MA-3)
  diag_media TEXT NOT NULL DEFAULT '',         -- None used | Scanned before use | Not scanned (MA-3(2), 3.7.4)
  mfa INTEGER NOT NULL DEFAULT 0,              -- nonlocal: multifactor authentication (MA-4c, 3.7.5)
  session_ended INTEGER NOT NULL DEFAULT 0,    -- nonlocal: sessions and connections ended (MA-4e, 3.7.5)
  removed TEXT NOT NULL DEFAULT '',            -- components removed or replaced, with identification numbers
  offsite_media TEXT NOT NULL DEFAULT '',      -- off site: how storage media were handled before it left (MA-2d, 3.7.3)
  sanitization_id INTEGER REFERENCES media_sanitization(id) ON DELETE SET NULL,
  checked_by TEXT NOT NULL DEFAULT '',         -- who checked the affected controls still work (MA-2e)
  checked_on TEXT,
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL, -- work order or service report
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS maintenance_records_system ON maintenance_records(system_id);
-- Authorized maintenance organizations and personnel (MA-5a): who may maintain the system, and whether without an escort.
CREATE TABLE IF NOT EXISTS maintenance_personnel (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',               -- blank for an organization listed as a whole
  organization TEXT NOT NULL DEFAULT '',
  access TEXT NOT NULL DEFAULT '',             -- the access authorizations held (clearance, accounts)
  unescorted INTEGER NOT NULL DEFAULT 0,       -- may work without an escort: holds the required access (MA-5b)
  authorized_until TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS maintenance_personnel_system ON maintenance_personnel(system_id);
-- Facilities a system runs in (PE-2, PE-3, PE-18) and each area's approval for classified processing.
CREATE TABLE IF NOT EXISTS facilities (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,                          -- "Bldg 12, Room 104"
  location TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT '',               -- SCIF | Open storage area | Closed area | Controlled area | Data center | Cloud provider | Other
  status TEXT NOT NULL DEFAULT 'In use',       -- In use | Planned | Retired
  approved_level TEXT NOT NULL DEFAULT '',     -- None | Confidential | Secret | Top Secret | Top Secret/SCI
  approval_ref TEXT NOT NULL DEFAULT '', approved_by TEXT NOT NULL DEFAULT '',
  approved_on TEXT, review_due TEXT,
  notes TEXT NOT NULL DEFAULT '',
  owner_id INTEGER,                            -- who keeps the approval current: gets its review reminders, sees it on My work
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL, -- the approval letter or accreditation record
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS facilities_system ON facilities(system_id);
-- How a system handles each FedRAMP 2026 rule (FRR) and Key Security Indicator (KSI), as FedRAMP's default artifacts ask:
-- the explanation of how it is followed (or the reason and risk if not), and who verified it or accepted the reason.
-- FedRAMP vulnerability records (VER, VDR-TFR): a grouping of detected findings (a scan plugin across hosts, a connector
-- finding, or one entered by hand), its evaluation, N-rating reductions, acceptance and final disposition.
CREATE TABLE IF NOT EXISTS fr_vulns (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'manual',         -- scan | finding | manual
  source_ref TEXT NOT NULL DEFAULT '',            -- the scan plugin ID or connector finding ID
  title TEXT NOT NULL, cves TEXT NOT NULL DEFAULT '[]',
  detected_at TEXT NOT NULL, detection_source TEXT NOT NULL DEFAULT '', evaluated_at TEXT,
  irv INTEGER, lev INTEGER, pain INTEGER, reductions TEXT NOT NULL DEFAULT '[]', next_at TEXT, next_rating INTEGER,
  accepted INTEGER NOT NULL DEFAULT 0, acceptance TEXT NOT NULL DEFAULT '', disposition TEXT NOT NULL DEFAULT '', disposed_at TEXT,
  impact TEXT NOT NULL DEFAULT '', supplementary TEXT NOT NULL DEFAULT '',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS fr_vulns_system ON fr_vulns(system_id);
CREATE UNIQUE INDEX IF NOT EXISTS fr_vulns_source ON fr_vulns(system_id, source, source_ref) WHERE source <> 'manual';
-- Accreditation program workflows: what is recorded or attested for each item of a program's stages (values as JSON).
CREATE TABLE IF NOT EXISTS accred_items (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  program TEXT NOT NULL, item_id TEXT NOT NULL,
  vals TEXT NOT NULL DEFAULT '{}', attested INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (system_id, program, item_id)
);
-- Posture reports received from the organizations this one oversees (one file each, as produced there; checksum verified on import).
CREATE TABLE IF NOT EXISTS posture_reports (
  id INTEGER PRIMARY KEY,
  organization TEXT NOT NULL, unit TEXT, as_of TEXT NOT NULL, sha256 TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL, filename TEXT NOT NULL DEFAULT '',
  received_by INTEGER, received_at TEXT NOT NULL DEFAULT (datetime('now')),
  came_through TEXT                            -- v122: the organization whose report passed this one on (null when received directly)
);
CREATE INDEX IF NOT EXISTS posture_reports_org ON posture_reports(organization, unit, as_of);
-- Overseen organizations' RAMP installations whose posture reports are pulled (connected mode). The token is read from an
-- RMF_INTEG_ environment variable named here; it is never stored.
CREATE TABLE IF NOT EXISTS posture_sources (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, url TEXT NOT NULL, token_env TEXT NOT NULL, query TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1, last_try TEXT, last_ok TEXT, last_result TEXT NOT NULL DEFAULT '',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Organizations expected to send posture reports, and how often (v123).
CREATE TABLE IF NOT EXISTS posture_expected (
  id INTEGER PRIMARY KEY,
  organization TEXT NOT NULL, unit TEXT, every_days INTEGER NOT NULL DEFAULT 30, note TEXT NOT NULL DEFAULT '',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Public keys trusted to sign posture reports, each registered to an organization (v125). Fingerprint: SHA-256 of the DER SPKI.
CREATE TABLE IF NOT EXISTS posture_keys (
  fingerprint TEXT PRIMARY KEY,
  organization TEXT NOT NULL, public_key TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  added_by INTEGER, added_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Account requests from the sign-in page (AC-2): approved or denied by an administrator; approval creates the account.
CREATE TABLE IF NOT EXISTS account_requests (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,                    -- the code the requester keeps
  username TEXT NOT NULL COLLATE NOCASE, display_name TEXT NOT NULL, email TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '', supervisor TEXT NOT NULL DEFAULT '',
  system_id INTEGER REFERENCES systems(id) ON DELETE SET NULL, role TEXT NOT NULL DEFAULT '', justification TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,                 -- set by the requester, hashed as for any account; cleared once decided
  rob_version TEXT NOT NULL, rob_ack_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',       -- Pending | Approved | Denied
  decided_by INTEGER, decided_at TEXT, note TEXT NOT NULL DEFAULT '', user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- FedRAMP Certification Package Overview (FRC-CSO-PKG): what is entered for it, as JSON; the rest comes from the system.
CREATE TABLE IF NOT EXISTS fr_cpo (
  system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  entries TEXT NOT NULL DEFAULT '{}', updated_by INTEGER, updated_at TEXT
);
-- FedRAMP Ongoing Certification Reports (CCM-OCR-AVL): each 3-month period, with what is entered per report as JSON.
CREATE TABLE IF NOT EXISTS fr_ocr_reports (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  period_from TEXT NOT NULL, period_to TEXT NOT NULL,
  entries TEXT NOT NULL DEFAULT '{}',             -- data changes, recommendations, agencies, accepted summary, feedback summary
  sent_at TEXT, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS fr_ocr_reports_system ON fr_ocr_reports(system_id);
CREATE TABLE IF NOT EXISTS fr_responses (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                          -- FRR | KSI
  item_id TEXT NOT NULL,                       -- VDR-CSO-DET, KSI-CED-RAT
  stance TEXT NOT NULL DEFAULT '',             -- FRR: Followed | Not followed; KSI: Demonstrated | Not demonstrated
  explanation TEXT NOT NULL DEFAULT '',
  cycle TEXT NOT NULL DEFAULT '',              -- KSI: the cycle of measures implemented persistently
  verified_by TEXT NOT NULL DEFAULT '', verified_on TEXT,
  release TEXT NOT NULL DEFAULT '',            -- the rules release the response was recorded against
  updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (system_id, kind, item_id)
);
-- PKI certificates a system presents or relies on (SC-12, SC-17). Fields only: the certificate file is not stored.
CREATE TABLE IF NOT EXISTS certificates (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  component_id INTEGER REFERENCES components(id) ON DELETE SET NULL,
  name TEXT NOT NULL,                          -- where it is used: "Portal (external TLS)"
  use TEXT NOT NULL DEFAULT '',                -- TLS server | TLS client | Code signing | ...
  status TEXT NOT NULL DEFAULT 'In use',       -- In use | Retired
  subject TEXT NOT NULL DEFAULT '', issuer TEXT NOT NULL DEFAULT '',
  issuer_type TEXT NOT NULL DEFAULT '',        -- DoD PKI | DoD ECA | Federal PKI | Commercial | Internal CA | Self-signed
  serial TEXT NOT NULL DEFAULT '',
  not_before TEXT, not_after TEXT,
  key_alg TEXT NOT NULL DEFAULT '', key_size INTEGER, curve TEXT NOT NULL DEFAULT '',
  sans TEXT NOT NULL DEFAULT '',
  sha256 TEXT NOT NULL DEFAULT '',             -- fingerprint, for recognizing a certificate uploaded again
  source TEXT NOT NULL DEFAULT 'Entered',      -- Uploaded (fields read from the file) | Entered
  owner_id INTEGER,                            -- who renews it: gets its reminders and sees it on My work
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS certificates_system ON certificates(system_id);
-- Personnel security (PS-3, PS-6): each person's eligibility, investigation and SF 312, kept by administrators.
CREATE TABLE IF NOT EXISTS personnel_security (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  eligibility TEXT NOT NULL DEFAULT '',        -- None | Confidential | Secret | Top Secret
  investigation TEXT NOT NULL DEFAULT '',      -- Tier 1 to Tier 5, or Other
  investigated_on TEXT,                        -- when the investigation closed
  cv_enrolled INTEGER NOT NULL DEFAULT 0,      -- enrolled in continuous vetting
  nda_signed_on TEXT,                          -- SF 312, Classified Information Nondisclosure Agreement
  debriefed_on TEXT,                           -- security debriefing when access ended (PS-4)
  interim INTEGER NOT NULL DEFAULT 0,          -- the eligibility is an interim determination
  verified_on TEXT, verified_in TEXT NOT NULL DEFAULT '',   -- last checked against the system of record (for example DISS)
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Security directives (SI-5): TASKORDs, FRAGORDs, CISA directives and agency memos, and each system's response.
CREATE TABLE IF NOT EXISTS directives (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL,                        -- the order's own identifier, such as TASKORD 26-0042
  kind TEXT NOT NULL DEFAULT 'TASKORD',
  title TEXT NOT NULL DEFAULT '',
  issuer TEXT NOT NULL DEFAULT '',
  issued_on TEXT, ack_due TEXT, comply_due TEXT, report_due TEXT,
  actions TEXT NOT NULL DEFAULT '',            -- a summary of the required actions, at this system's handling level
  reference TEXT NOT NULL DEFAULT '',          -- where the order itself is kept
  controls TEXT NOT NULL DEFAULT '',           -- related controls, such as "SI-2, CM-6"
  pkg_query TEXT NOT NULL DEFAULT '', pkg_versions TEXT NOT NULL DEFAULT '', -- a package search that finds the systems affected
  status TEXT NOT NULL DEFAULT 'Open',         -- Open | Closed
  closed_note TEXT NOT NULL DEFAULT '', closed_at TEXT,
  reported_on TEXT, reported_by INTEGER, report_ref TEXT NOT NULL DEFAULT '', -- the compliance report sent to the issuer
  passed_on_at TEXT,                           -- when it was last passed on to the organizations below (v126)
  received_from TEXT, received_at TEXT,        -- the organization above whose RAMP it was pulled from, and when last (v127)
  closed_above_at TEXT, closed_above_note TEXT NOT NULL DEFAULT '', -- the organization above closed or rescinded it (v128)
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE TABLE IF NOT EXISTS directive_systems (
  directive_id INTEGER NOT NULL REFERENCES directives(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'Not started',  -- see RESPONSES in directives-core
  acknowledged_on TEXT, completed_on TEXT,
  extension_to TEXT,                           -- the later compliance date the issuer granted
  notes TEXT NOT NULL DEFAULT '',
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,   -- evidence of compliance, or the report to the issuer
  poam_id INTEGER REFERENCES poam_items(id) ON DELETE SET NULL,
  updated_by INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (directive_id, system_id)
);
CREATE INDEX IF NOT EXISTS directive_systems_system ON directive_systems(system_id);
-- IA and IA-enabled products and their NIAP evaluation (SA-4(7); CNSSP 11), one row per inventory component.
CREATE TABLE IF NOT EXISTS ia_products (
  component_id INTEGER PRIMARY KEY REFERENCES components(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'IA product',     -- IA product | IA-enabled product
  technology TEXT NOT NULL DEFAULT '',         -- technology type, as NIAP groups protection profiles
  niap TEXT NOT NULL DEFAULT '',               -- Evaluated | In evaluation | Not evaluated | No protection profile
  pcl_id TEXT NOT NULL DEFAULT '',             -- Product Compliant List entry (NIAP validation ID)
  pp TEXT NOT NULL DEFAULT '',                 -- protection profile(s) evaluated against
  maintenance_date TEXT,                       -- PCL assurance maintenance date
  waiver TEXT NOT NULL DEFAULT '',             -- waiver or risk acceptance when not evaluated
  waiver_expires TEXT,                         -- when that waiver ends
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ia_products_system ON ia_products(system_id);
-- Reciprocity: other organizations that accept this system's authorization, what they were given, and until when.
CREATE TABLE IF NOT EXISTS reciprocity (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  organization TEXT NOT NULL,
  poc TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Requested',    -- Requested | Accepted | Declined | Withdrawn
  requested_on TEXT,
  decided_on TEXT,
  expires_on TEXT,
  basis TEXT NOT NULL DEFAULT '',              -- what was shared: package documents and their versions
  conditions TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Terms and conditions of an authorization, each tracked to a due date and closed with evidence (SP 800-37 Task R-4).
CREATE TABLE IF NOT EXISTS ato_conditions (
  id INTEGER PRIMARY KEY,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  authorization_id INTEGER REFERENCES authorizations(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  due_date TEXT,
  owner_id INTEGER,
  status TEXT NOT NULL DEFAULT 'Open',         -- Open | Met | Waived
  evidence TEXT NOT NULL DEFAULT '',           -- how it was met, or why the AO waived it
  closed_on TEXT,
  closed_by INTEGER,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ato_conditions_system ON ato_conditions(system_id);
-- Contracts and the CMMC status they require, with the information systems that process their FCI or CUI.
CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',             -- the CMMC status required (cmmc-l1 ... cmmc-l3), or '' for none
  handles TEXT NOT NULL DEFAULT '',            -- FCI | CUI
  starts_on TEXT,
  ends_on TEXT,
  cage_codes TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contract_systems (
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  PRIMARY KEY (contract_id, system_id)
);
-- Subcontractors on a contract and their CMMC status, checked against the flow-down of 32 CFR 170.23.
CREATE TABLE IF NOT EXISTS contract_subs (
  id INTEGER PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cage TEXT NOT NULL DEFAULT '',
  handles TEXT NOT NULL DEFAULT '',            -- FCI | CUI
  required TEXT NOT NULL DEFAULT '',           -- set by DoD guidance for the subcontract; '' = per 170.23(a)
  status TEXT NOT NULL DEFAULT '',             -- the subcontractor's CMMC status (cmmc-l1 ... cmmc-l3)
  conditional INTEGER NOT NULL DEFAULT 0,      -- Conditional rather than Final
  status_date TEXT,
  uid TEXT NOT NULL DEFAULT '',                -- assessment unique identifier
  affirmed_on TEXT,                            -- latest affirmation seen in SPRS
  verified_on TEXT,                            -- when the prime last checked SPRS
  poc TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER,
  updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS contract_subs_contract ON contract_subs(contract_id);
-- The frameworks an operator says a system must meet, and why (a contract, solicitation or policy).
CREATE TABLE IF NOT EXISTS system_frameworks (
  system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  basis TEXT NOT NULL DEFAULT '',
  added_by INTEGER,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (system_id, target)
);
-- External assessors (a C3PAO's or DCMA DIBCAC's) assigned to one CMMC assessment. Their accounts (users.external_org)
-- reach only the assessments they are assigned to, through the assessor pages, and hold no system or unit role.
CREATE TABLE IF NOT EXISTS fw_assessors (
  assessment_id INTEGER NOT NULL REFERENCES fw_assessments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  until TEXT,                                  -- last day of access; open-ended when null
  added_by INTEGER,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  removed_by INTEGER,
  removed_at TEXT,
  PRIMARY KEY (assessment_id, user_id)
);
CREATE INDEX IF NOT EXISTS fw_assessors_user ON fw_assessors(user_id);
-- The CMMC Assessment Process (CAP) of a third-party assessment: each milestone's planned date, date done and owner
-- (cap-core.ts names the milestones).
CREATE TABLE IF NOT EXISTS fw_cap (
  assessment_id INTEGER NOT NULL REFERENCES fw_assessments(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  planned_on TEXT,
  done_on TEXT,
  owner TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  updated_by INTEGER,
  updated_at TEXT,
  PRIMARY KEY (assessment_id, key)
);
CREATE TABLE IF NOT EXISTS fw_affirmations (
  id INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES fw_assessments(id) ON DELETE CASCADE,
  affirmed_on TEXT NOT NULL,
  occasion TEXT NOT NULL,                      -- Conditional status | Final status | POA&M closeout | Annual
  official TEXT NOT NULL,
  official_title TEXT NOT NULL,
  contact TEXT NOT NULL,
  recorded_by INTEGER,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Framework profiles beyond 800-53 / 800-171 / CMMC: one row per edition, so editions coexist.
CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY,
  family TEXT NOT NULL,                        -- stable across editions, for example iso-27001
  title TEXT NOT NULL,
  publisher TEXT NOT NULL DEFAULT '',
  edition TEXT NOT NULL,                       -- for example 2022, 4.0.1, or product + benchmark version + profile
  kind TEXT NOT NULL,                          -- PROFILE_KINDS: a law is never shown as a control catalog
  content TEXT NOT NULL,                       -- Customer-provided | Openly licensed | Identifiers only
  source TEXT NOT NULL DEFAULT '',             -- where the content came from
  license_note TEXT NOT NULL DEFAULT '',
  effective_from TEXT, effective_to TEXT,
  status TEXT NOT NULL DEFAULT 'Active',       -- Active | Superseded | Withdrawn
  file_name TEXT NOT NULL DEFAULT '', file_sha256 TEXT NOT NULL DEFAULT '',
  imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(family, edition)
);
CREATE TABLE IF NOT EXISTS profile_reqs (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  ref TEXT NOT NULL, parent_ref TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'Requirement',    -- Domain | Requirement | Control | Safeguard | Objective
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE(profile_id, ref)
);
-- The shared library of internal controls, mapped many-to-many to profile requirements.
CREATE TABLE IF NOT EXISTS lib_controls (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  statement TEXT NOT NULL DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Active',       -- Active | Retired
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lib_mappings (
  id INTEGER PRIMARY KEY,
  control_id INTEGER NOT NULL REFERENCES lib_controls(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  req_ref TEXT NOT NULL,
  relation TEXT NOT NULL,                      -- Full | Partial | Supporting
  rationale TEXT NOT NULL DEFAULT '',
  limitations TEXT NOT NULL DEFAULT '',        -- what the control does not cover of the requirement
  confidence TEXT NOT NULL DEFAULT 'Medium',   -- Low | Medium | High
  origin TEXT NOT NULL DEFAULT 'Manual',       -- Manual | Imported | Suggested (none is coverage until accepted)
  review TEXT NOT NULL DEFAULT 'Awaiting review', -- Awaiting review | Accepted | Rejected
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, reviewed_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(control_id, profile_id, req_ref)
);
-- Assessments against one profile edition, for the organization (system_id NULL) or one system.
CREATE TABLE IF NOT EXISTS profile_assessments (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  system_id INTEGER REFERENCES systems(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,                          -- ASSESS_TYPES (SOC 2 Type 1 / Type 2 kept apart)
  as_of TEXT, period_start TEXT, period_end TEXT,
  status TEXT NOT NULL DEFAULT 'Planned',      -- Planned | In progress | Completed (completed is read-only)
  assessor TEXT NOT NULL DEFAULT '',
  formal_ref TEXT NOT NULL DEFAULT '',         -- a report or certificate reference: recorded, never computed
  carried_from INTEGER REFERENCES profile_assessments(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, completed_at TEXT,
  reopen_note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS profile_results (
  assessment_id INTEGER NOT NULL REFERENCES profile_assessments(id) ON DELETE CASCADE,
  req_ref TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT 'Not assessed',
  implementation TEXT NOT NULL DEFAULT 'Not recorded',
  evidence TEXT NOT NULL DEFAULT 'Not collected',
  evidence_ref TEXT NOT NULL DEFAULT '', evidence_on TEXT,
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  remediation TEXT NOT NULL DEFAULT 'None',
  justification TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  previously TEXT NOT NULL DEFAULT '',          -- the earlier assessment's result, shown as a reference only
  assessed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, assessed_at TEXT,
  PRIMARY KEY(assessment_id, req_ref)
);
-- Evidence held against a library control and reused through its accepted mappings.
CREATE TABLE IF NOT EXISTS lib_evidence (
  id INTEGER PRIMARY KEY,
  control_id INTEGER NOT NULL REFERENCES lib_controls(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                          -- EVIDENCE_KINDS
  title TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',          -- document number, ticket, report or location
  source_product TEXT NOT NULL DEFAULT '',     -- for tool output: the product and connector it came from
  system_id INTEGER REFERENCES systems(id) ON DELETE CASCADE, -- set when the evidence is about one system
  artifact_id INTEGER REFERENCES artifacts(id) ON DELETE SET NULL,
  collected_on TEXT, valid_until TEXT,
  review TEXT NOT NULL DEFAULT 'Awaiting review',
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, reviewed_at TEXT,
  added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Whether a framework profile family applies to a system (or, with no system, to the organization), as decided.
CREATE TABLE IF NOT EXISTS profile_applicability (
  id INTEGER PRIMARY KEY,
  family TEXT NOT NULL,
  system_id INTEGER REFERENCES systems(id) ON DELETE CASCADE,
  unit_id INTEGER REFERENCES org_units(id) ON DELETE CASCADE, -- a business unit (with no system); neither: the organization
  decision TEXT NOT NULL,                      -- Applies | Does not apply | Under review
  rationale TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
  review_by TEXT,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Integration findings linked to library controls: live context for assessors, never an assessment result.
CREATE TABLE IF NOT EXISTS lib_finding_links (
  id INTEGER PRIMARY KEY,
  control_id INTEGER NOT NULL REFERENCES lib_controls(id) ON DELETE CASCADE,
  finding_id INTEGER NOT NULL REFERENCES integ_findings(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  linked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(control_id, finding_id)
);
CREATE INDEX IF NOT EXISTS lib_finding_links_finding ON lib_finding_links(finding_id);
-- Mapping suggestions someone dismissed, so they are not offered again (the suggestions themselves are computed).
CREATE TABLE IF NOT EXISTS lib_suggest_dismissed (
  id INTEGER PRIMARY KEY,
  control_id INTEGER NOT NULL REFERENCES lib_controls(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  req_ref TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  dismissed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  dismissed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(control_id, profile_id, req_ref)
);
-- TAXII 2.1 collections pulled for threat intelligence (read-only). Secrets are environment variable names.
CREATE TABLE IF NOT EXISTS ti_feeds (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  api_root TEXT NOT NULL, collection_id TEXT NOT NULL,
  auth TEXT NOT NULL DEFAULT 'none',           -- none | basic | bearer
  username TEXT NOT NULL DEFAULT '',
  secret_env TEXT NOT NULL DEFAULT '',         -- RMF_INTEG_... holding the password or token
  added_after TEXT,                            -- the server's X-TAXII-Date-Added-Last from the last stored page
  schedule_hours INTEGER,                      -- NULL: manual only
  enabled INTEGER NOT NULL DEFAULT 1,
  last_attempt_at TEXT, last_success_at TEXT, last_error TEXT, last_result TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(api_root, collection_id)
);
-- Threat intelligence from STIX 2.1 bundles: context for findings, never a status or risk input.
CREATE TABLE IF NOT EXISTS ti_objects (
  id INTEGER PRIMARY KEY,
  stix_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, spec_version TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  created TEXT, modified TEXT, valid_from TEXT, valid_until TEXT,
  cves TEXT NOT NULL DEFAULT '[]', attack_ids TEXT NOT NULL DEFAULT '[]',
  pattern TEXT NOT NULL DEFAULT '',            -- stored as text, never evaluated
  pattern_type TEXT NOT NULL DEFAULT '',
  confidence INTEGER, labels TEXT NOT NULL DEFAULT '[]',
  marking TEXT NOT NULL DEFAULT '',            -- TLP or other marking from the bundle
  source_file TEXT NOT NULL DEFAULT '', bundle_id TEXT NOT NULL DEFAULT '', file_sha256 TEXT NOT NULL DEFAULT '',
  imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

type G = typeof globalThis & { __rmfDb?: DatabaseSync; __rmfSchema?: string };

function open(): DatabaseSync {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, "rmf.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  db.prepare("INSERT INTO settings(key, value) VALUES ('schema_version', ?) ON CONFLICT DO NOTHING").run(String(SCHEMA_VERSION));
  migrate(db);
  return db;
}

/** Additive migrations for databases created by earlier versions. Each step is idempotent. */
function migrate(db: DatabaseSync) {
  const cols = (t: string) => new Set((db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
  const add = (t: string, defs: Record<string, string>) => { const have = cols(t); for (const [c, d] of Object.entries(defs)) if (!have.has(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`); };
  // v2: CAC/PIV certificate binding
  add("users", { cert_edipi: "TEXT", cert_upn: "TEXT", cert_subject: "TEXT", cert_fingerprint: "TEXT", cert_bound_at: "TEXT" });
  db.exec("CREATE INDEX IF NOT EXISTS users_edipi ON users(cert_edipi); CREATE INDEX IF NOT EXISTS users_upn ON users(cert_upn COLLATE NOCASE);");
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("2", 2);
  // v3: ports seen per scanned host, for the PPSM registry check
  add("scan_hosts", { ports: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("3", 3);
  // v4: hardware/software baseline fields and end of support
  add("components", {
    component_type: "TEXT NOT NULL DEFAULT ''", model: "TEXT NOT NULL DEFAULT ''", serial: "TEXT NOT NULL DEFAULT ''", os: "TEXT NOT NULL DEFAULT ''",
    approval_status: "TEXT NOT NULL DEFAULT ''", approval_date: "TEXT", eol_date: "TEXT", extended_eol_date: "TEXT", eol_source: "TEXT NOT NULL DEFAULT ''", support_note: "TEXT NOT NULL DEFAULT ''",
    software_type: "TEXT NOT NULL DEFAULT ''", license: "TEXT NOT NULL DEFAULT ''", public_facing: "INTEGER NOT NULL DEFAULT 0", virtual_asset: "INTEGER NOT NULL DEFAULT 0", critical_asset: "INTEGER NOT NULL DEFAULT 0",
    source: "TEXT NOT NULL DEFAULT 'Manual'", updated_at: "TEXT",
  });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("4", 4);
  // v5: privacy_assessments (PTA/PIA) is created by SCHEMA; nothing to alter.
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("5", 5);
  // v6: interconnections is created by SCHEMA; nothing to alter.
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("6", 6);
  // v7: per-user reminder opt-out; reminder_log is created by SCHEMA
  add("users", { email_reminders: "INTEGER NOT NULL DEFAULT 1" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("7", 7);
  // v8: OpenID Connect identity bound to an account (issuer + subject); oidc_states is created by SCHEMA
  add("users", { oidc_iss: "TEXT", oidc_sub: "TEXT" });
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_oidc ON users(oidc_iss, oidc_sub) WHERE oidc_sub IS NOT NULL;");
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("8", 8);
  // v9: eMASS REST API sync state; the map, sent and log tables are created by SCHEMA
  add("systems", { emass_system_id: "INTEGER" });
  add("poam_items", { emass_poam_id: "INTEGER", emass_display_id: "INTEGER", emass_hash: "TEXT", emass_synced_at: "TEXT" });
  add("poam_milestones", { emass_milestone_id: "INTEGER", emass_hash: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("9", 9);
  // v10: eMASS control implementation plan push (emass_slcm, emass_control_sent created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("10", 10);
  // v11: recurring_reviews and review_events are created by SCHEMA
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("11", 11);
  // v12: package_log is created by SCHEMA
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("12", 12);
  // v13: inventory components linked to eMASS hardware/software baseline assets
  add("components", { emass_asset_id: "TEXT", emass_hash: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("13", 13);
  // v14: roles and the administrator flag granted from identity-provider groups are marked, so only those are revoked
  add("system_roles", { source: "TEXT NOT NULL DEFAULT 'manual'" });
  add("users", { admin_source: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("14", 14);
  // v15: emass_file_imports is created by SCHEMA
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("15", 15);
  // v16: iavm_notices is created by SCHEMA
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("16", 16);
  // v17: hash-chained audit log (AU-9). Entries written before this version are sealed into the chain now; the chain can only
  // vouch for them from this moment, which is recorded in the audit_chain_start setting.
  add("audit_log", { prev_hash: "TEXT", hash: "TEXT" });
  if (!db.prepare("SELECT 1 AS x FROM settings WHERE key = 'audit_chain_start'").get()) {
    const rows = db.prepare("SELECT id, at, user_id, username, system_id, action, entity, entity_id, details FROM audit_log WHERE hash IS NULL ORDER BY id").all() as unknown as AuditRow[];
    const set = db.prepare("UPDATE audit_log SET prev_hash = ?, hash = ? WHERE id = ?");
    let prev = (db.prepare("SELECT hash FROM audit_log WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1").get() as { hash: string } | undefined)?.hash ?? GENESIS;
    db.exec("BEGIN");
    for (const r of rows) { const h = hashEntry(prev, r); set.run(prev, h, r.id); prev = h; }
    db.prepare("INSERT INTO settings(key, value) VALUES ('audit_chain_start', ?)").run(JSON.stringify({ at: new Date().toISOString(), sealed_existing: rows.length, first_id: rows[0]?.id ?? null }));
    db.exec("COMMIT");
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("17", 17);
  // v18: audit_archives is created by SCHEMA (AU-11 retention)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("18", 18);
  // v19: account management (AC-2): inactivity disabling and account reviews (account_reviews is created by SCHEMA)
  add("users", { reenabled_at: "TEXT", inactivity_exempt: "INTEGER NOT NULL DEFAULT 0", disabled_reason: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("19", 19);
  // v20: session lock and termination (AC-11, AC-12): last activity and client details per session
  add("sessions", { last_seen_at: "TEXT", user_agent: "TEXT", ip: "TEXT" });
  // Sessions open at upgrade start their idle period now, rather than all locking at once.
  db.prepare("UPDATE sessions SET last_seen_at = ? WHERE last_seen_at IS NULL").run(new Date().toISOString());
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("20", 20);
  // v21: previous logon notification (AC-9)
  add("users", { last_login_ip: "TEXT", last_login_method: "TEXT", failed_since_success: "INTEGER NOT NULL DEFAULT 0", last_failed_at: "TEXT" });
  add("sessions", { login_notice: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("21", 21);
  // v22: separation of duties (AC-5): POA&M closure validation (poam_closures is created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("22", 22);
  // v23: continuous monitoring reporting (CA-7): monthly snapshots and reports (tables are created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("23", 23);
  // v24: incident handling and reporting (IR-4, IR-5, IR-6) (tables are created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("24", 24);
  // v25: contingency planning (CP-2, CP-4) (tables are created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("25", 25);
  // v26: supply chain risk management (SR family): SBOMs and suppliers (tables are created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("26", 26);
  // v27: risk register (RA-3, PM-28) on the existing risk_assessments table
  add("risk_assessments", { threat_type: "TEXT NOT NULL DEFAULT ''", owner: "TEXT NOT NULL DEFAULT ''", status: "TEXT NOT NULL DEFAULT 'Open'", response_plan: "TEXT NOT NULL DEFAULT ''", controls: "TEXT NOT NULL DEFAULT ''", poam_id: "INTEGER", residual_likelihood: "TEXT", residual_impact: "TEXT", residual: "TEXT", acceptance_rationale: "TEXT NOT NULL DEFAULT ''", accepted_by: "INTEGER", accepted_at: "TEXT", acceptance_expires: "TEXT", reviewed_at: "TEXT", created_by: "INTEGER", updated_at: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("27", 27);
  // v28: external (cloud) providers and customer responsibility matrices (external_providers is created by SCHEMA)
  add("system_controls", { provider_id: "INTEGER", provider_statement: "TEXT NOT NULL DEFAULT ''", customer_responsibility: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("28", 28);
  // v29: change control board workflow (CM-3, CM-4)
  add("change_requests", { emergency: "INTEGER NOT NULL DEFAULT 0", analyzed_by: "INTEGER", analyzed_at: "TEXT", decided_by: "INTEGER", decided_at: "TEXT", decision_note: "TEXT NOT NULL DEFAULT ''", implemented_by: "INTEGER", implemented_at: "TEXT", verified_by: "INTEGER", verified_at: "TEXT" });
  add("system_controls", { reassess_change_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("29", 29);
  // v30: organization hierarchy. effective_roles = roles granted on the system plus roles granted on its unit or any unit
  // above it. Every authorization read goes through this view; writes (including SSO group sync) stay on system_roles.
  add("systems", { org_unit_id: "INTEGER" });
  db.exec(`DROP VIEW IF EXISTS effective_roles;
    CREATE VIEW effective_roles AS
    WITH RECURSIVE anc(unit_id, ancestor) AS (
      -- Each unit with itself and every unit above it: small (units times depth), whatever the number of systems, so a
      -- lookup for one system reads that system's row by its key instead of walking every system's units.
      SELECT id, id FROM org_units
      UNION
      SELECT anc.unit_id, o.parent_id FROM anc JOIN org_units o ON o.id = anc.ancestor WHERE o.parent_id IS NOT NULL
    )
    SELECT system_id, user_id, role, source, NULL AS via_unit FROM system_roles
    UNION ALL
    SELECT s.id AS system_id, r.user_id, r.role, 'org' AS source, r.org_unit_id AS via_unit
      FROM systems s JOIN anc ON anc.unit_id = s.org_unit_id JOIN org_roles r ON r.org_unit_id = anc.ancestor;`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("30", 30);
  // v31: unit roles granted by identity-provider groups
  add("org_roles", { source: "TEXT NOT NULL DEFAULT 'manual'" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("31", 31);
  // v32: evidence requests (assessment data calls); artifacts can answer one
  add("artifacts", { evidence_request_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("32", 32);
  // v33: comment threads and @mentions (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("33", 33);
  // v34: registration profile (classification, networks, NSS, HVA, cloud level, CSSP alignment; table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("34", 34);
  // v35: organization policy and procedure library (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("35", 35);
  // v36: RMF schedule (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("36", 36);
  // v37: access requests (table in SCHEMA) and rules-of-behavior acknowledgement (PL-4)
  add("users", { rob_version: "TEXT", rob_ack_at: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("37", 37);
  // v38: CISA KEV catalog (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("38", 38);
  // v39: API tokens (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("39", 39);
  // v40: artifact versions and reviews
  add("artifacts", { supersedes_id: "INTEGER", superseded_at: "TEXT", superseded_by: "INTEGER", reviewed_at: "TEXT", reviewed_by: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("40", 40);
  // v41: metrics snapshots (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("41", 41);
  // v42: named owners for POA&M items and controls
  add("poam_items", { owner_id: "INTEGER" });
  add("system_controls", { owner_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("42", 42);
  // v43: unified cybersecurity integration layer (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("43", 43);
  // v44: integration findings linked to POA&M items
  add("integ_findings", { poam_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("44", 44);
  // v45: which connectors reported each integration asset (for inventory reconciliation)
  add("integ_assets", { seen_by: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("45", 45);
  // v46: security tool alerts linked to incident records
  add("integ_findings", { incident_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("46", 46);
  // v47: passing configuration checks are "Not a finding". Existing findings count as having been open, except
  // configuration findings whose every observation the source reports as passed or not applicable; those still awaiting
  // verification become "Not a finding" (ones a person already closed are left as they are).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('integ_findings') WHERE name = 'ever_open'").get()) {
    db.exec("ALTER TABLE integ_findings ADD COLUMN ever_open INTEGER NOT NULL DEFAULT 0");
    db.exec(`UPDATE integ_findings SET ever_open = 1 WHERE NOT (type = 'configuration' AND NOT EXISTS (SELECT 1 FROM integ_obs o WHERE o.finding_id = integ_findings.id AND o.state <> 'resolved at source'))`);
    db.exec("UPDATE integ_findings SET status = 'Not a finding' WHERE ever_open = 0 AND status = 'Fixed - pending verification'");
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("47", 47);
  // v48: NIST SP 800-171 and CMMC assessments (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("48", 48);
  // v49: CMMC scoping of inventory components (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("49", 49);
  // v50: the NIST SP 800-171 system security plan (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("50", 50);
  // v51: reassessments can start from an earlier assessment's results, each confirmed before completion
  add("fw_results", { carried: "INTEGER NOT NULL DEFAULT 0" });
  add("fw_assessments", { carried_from: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("51", 51);
  // v52: contracts and the CMMC status they require (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("52", 52);
  // v53: conditions of authorization tracked one by one (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("53", 53);
  // v54: reciprocity, the organizations that accept a system's authorization (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("54", 54);
  // v55: values for the SP 800-171 Rev 3 organization-defined parameters (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("55", 55);
  // v56: the cryptographic inventory (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("56", 56);
  // v57: written role appointments (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("57", 57);
  // v58: the media sanitization log (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("58", 58);
  // v59: subcontractors on contracts and their CMMC status (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("59", 59);
  // v60: organization values for the SP 800-171 Rev 3 parameters (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("60", 60);
  // v61: organization values for SP 800-53 parameters (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("61", 61);
  // v62: security directives (SI-5) and each system's response (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("62", 62);
  // v63: IA and IA-enabled products and their NIAP evaluation (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("63", 63);
  // v64: when the compliance report for a directive was sent to the issuer
  add("directives", { reported_on: "TEXT", reported_by: "INTEGER", report_ref: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("64", 64);
  // v65: the cross-domain solution on an interconnection and its NCDSMO Baseline List status
  add("interconnections", { cds_product: "TEXT NOT NULL DEFAULT ''", cds_baseline: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("65", 65);
  // v66: when an IA product's waiver ends
  add("ia_products", { waiver_expires: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("66", 66);
  // v67: the maintenance log (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("67", 67);
  // v68: the DISN connection approval in the registration profile
  add("registrations", { connection_approval: "TEXT NOT NULL DEFAULT ''", connection_ref: "TEXT NOT NULL DEFAULT ''", connection_expires: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("68", 68);
  // v69: the authorized maintenance personnel list (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("69", 69);
  // v70: who operates the system (agency or contractor), for the FISMA inventory
  add("registrations", { operated_by: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("70", 70);
  // v71: personnel security records (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("71", 71);
  // v72: the security debriefing when a person's access ends (PS-4)
  add("personnel_security", { debriefed_on: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("72", 72);
  // v73: PKI certificates (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("73", 73);
  // v74: facilities and their approval for classified processing (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("74", 74);
  // v75: interim eligibility on a personnel security record
  add("personnel_security", { interim: "INTEGER NOT NULL DEFAULT 0" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("75", 75);
  // v76: a certificate's owner
  add("certificates", { owner_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("76", 76);
  // v77: a facility's owner
  add("facilities", { owner_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("77", 77);
  // v78: a facility's approval document
  add("facilities", { artifact_id: "INTEGER REFERENCES artifacts(id) ON DELETE SET NULL" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("78", 78);
  // v79: framework profiles, the shared control library and its mappings (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("79", 79);
  // v80: assessments against a profile edition and their results (tables in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("80", 80);
  // v81: evidence on library controls (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("81", 81);
  // v82: threat intelligence objects from STIX 2.1 bundles (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("82", 82);
  // v83: dismissed mapping suggestions (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("83", 83);
  // v84: TAXII 2.1 feeds (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("84", 84);
  // v85: SP 800-53 controls a source names on an observation (such as Security Hub's related requirements)
  add("integ_obs", { controls: "TEXT NOT NULL DEFAULT '[]'" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("85", 85);
  // v86: integration findings linked to library controls (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("86", 86);
  // v87: framework profile applicability per system and for the organization (table in SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("87", 87);
  // v88: the format and version an import or sync read, kept on its run
  add("integ_runs", { format: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("88", 88);
  // v89: applicability for business units; the KEV catalog a finding was enriched from, and when
  add("profile_applicability", { unit_id: "INTEGER REFERENCES org_units(id) ON DELETE CASCADE" });
  db.exec("DROP INDEX IF EXISTS profile_applicability_one");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS profile_applicability_scope ON profile_applicability(family, COALESCE(system_id, 0), COALESCE(unit_id, 0))");
  add("integ_findings", { kev_catalog: "TEXT", kev_at: "TEXT" });
  add("profiles", { bench_product: "TEXT NOT NULL DEFAULT ''", bench_version: "TEXT NOT NULL DEFAULT ''", bench_profile: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("89", 89);
  // v90: an owner and due date for each requirement in a profile assessment
  add("profile_results", { owner_id: "INTEGER REFERENCES users(id) ON DELETE SET NULL", due_date: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("90", 90);
  // v91: the POA&M item raised for a profile assessment shortfall
  add("profile_results", { poam_id: "INTEGER REFERENCES poam_items(id) ON DELETE SET NULL" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("91", 91);
  // v92: completion is submitted for review and approved by someone else
  add("profile_assessments", { submitted_by: "INTEGER REFERENCES users(id) ON DELETE SET NULL", submitted_at: "TEXT", review_note: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("92", 92);
  // v93: the assessment completion rule chosen per system, and the rule each completed assessment was completed under
  add("systems", { profile_review_rule: "TEXT" });
  add("profile_assessments", { review_rule: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("93", 93);
  // v94: review rules for business units (systems inherit them), and every review step of an assessment kept
  add("org_units", { profile_review_rule: "TEXT" });
  db.exec(`CREATE TABLE IF NOT EXISTS profile_review_log (
    id INTEGER PRIMARY KEY,
    assessment_id INTEGER NOT NULL REFERENCES profile_assessments(id) ON DELETE CASCADE,
    at TEXT NOT NULL DEFAULT (datetime('now')),
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    rule TEXT,
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS profile_review_log_assessment ON profile_review_log(assessment_id, id);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("94", 94);
  // v95: how often a profile that applies is to be reassessed (months), on the applicability decision
  add("profile_applicability", { reassess_months: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("95", 95);
  // v96: an evidence request can be raised for a framework profile assessment's requirement
  add("evidence_requests", { profile_assessment_id: "INTEGER REFERENCES profile_assessments(id) ON DELETE SET NULL", profile_req_ref: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("96", 96);
  // v97: crosswalks between two profile editions, supplied by the customer
  db.exec(`CREATE TABLE IF NOT EXISTS crosswalk_sets (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    from_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    to_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT '', license_note TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL DEFAULT '', file_sha256 TEXT NOT NULL DEFAULT '',
    imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    imported_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS crosswalk_pairs (
    set_id INTEGER NOT NULL REFERENCES crosswalk_sets(id) ON DELETE CASCADE,
    from_ref TEXT NOT NULL, to_ref TEXT NOT NULL,
    relation TEXT NOT NULL DEFAULT 'Related',
    PRIMARY KEY (set_id, from_ref, to_ref)
  );`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("97", 97);
  // v98: records imported from another tool (OSCAL POA&M and assessment results; docs/GRC-SYNC-DESIGN.md) keep that tool's
  // UUID, so a re-import updates them instead of duplicating them
  add("poam_items", { ext_source: "TEXT", ext_id: "TEXT", ext_synced_at: "TEXT" });
  add("assessments", { ext_source: "TEXT", ext_id: "TEXT", ext_synced_at: "TEXT" });
  db.exec("CREATE INDEX IF NOT EXISTS poam_items_ext ON poam_items(system_id, ext_id) WHERE ext_id IS NOT NULL; CREATE INDEX IF NOT EXISTS assessments_ext ON assessments(system_id, ext_id) WHERE ext_id IS NOT NULL;");
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("98", 98);
  // v99: which tool owns a system's POA&M (NULL = RAMP); items imported from that tool are read-only here
  add("systems", { poam_owner: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("99", 99);
  // v100: column mappings for GRC tool exports (CSV, Excel, JSON), one per system, source and kind, reused on later imports
  db.exec(`CREATE TABLE IF NOT EXISTS grc_mappings (
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    source TEXT NOT NULL, kind TEXT NOT NULL, mapping TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (system_id, source, kind)
  );`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("100", 100);
  // v101: read-only pulls of a GRC tool's records (ServiceNow Table API), one per system, source and kind; secrets stay in
  // environment variables, only their names are stored
  db.exec(`CREATE TABLE IF NOT EXISTS grc_pulls (
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    source TEXT NOT NULL, kind TEXT NOT NULL, config TEXT NOT NULL,
    last_pulled_at TEXT, last_count INTEGER,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (system_id, source, kind)
  );`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("101", 101);
  // v102: information types from SP 800-60 Vol. 2 Rev. 1 (data/sp800-60). Earlier built-in rows that don't match it are
  // retired: kept for the systems that chose them, no longer offered. The data itself is synced at startup.
  add("info_types", { retired: "INTEGER NOT NULL DEFAULT 0", source: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("102", 102);
  // v103: an uploaded certificate's chain, checked at upload (the file isn't kept): status, what was found, and when
  add("certificates", { chain_status: "TEXT NOT NULL DEFAULT ''", chain_detail: "TEXT NOT NULL DEFAULT ''", chain_checked: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("103", 103);
  // v104: the uploaded certificate and the CA certificates uploaded with it (public; a file with a private key is refused),
  // so its chain and revocation are checked again when CRLs or the trust store change
  add("certificates", { pem: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("104", 104);
  // v105: an inventoried certificate's status from its CA's OCSP responder (connected mode; on upload and manual recheck)
  add("certificates", { ocsp_status: "TEXT NOT NULL DEFAULT ''", ocsp_detail: "TEXT NOT NULL DEFAULT ''", ocsp_checked: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("105", 105);
  // v106: the system's FedRAMP certification profile under the Consolidated Rules for 2026 (type, path, class)
  add("registrations", { fr_type: "TEXT NOT NULL DEFAULT ''", fr_path: "TEXT NOT NULL DEFAULT ''", fr_class: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("106", 106);
  // v107: fr_responses (created with the schema above): each system's responses to the FedRAMP 2026 rules and KSIs
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("107", 107);
  // v108: a cloud provider's FedRAMP package ID, checked against the loaded FedRAMP Marketplace data (fedramp_marketplace)
  add("external_providers", { fedramp_id: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("108", 108);
  // v109: the provider's Certification Package Overview URI, referenced by the FedRAMP Security Decision Record export
  add("registrations", { fr_cpo_uri: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("109", 109);
  // v110: a change's FedRAMP significant change evaluation and notices (SCN), as JSON; the offering's own FedRAMP ID
  add("change_requests", { scn: "TEXT NOT NULL DEFAULT '{}'" });
  add("registrations", { fr_id: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("110", 110);
  // v111: an incident's FedRAMP evaluation, Potential Agency Impact N-rating and report details (IEC), as JSON
  add("incidents", { fr: "TEXT NOT NULL DEFAULT '{}'" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("111", 111);
  // v112: fr_ocr_reports (created with the schema above): FedRAMP Ongoing Certification Reports
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("112", 112);
  // v113: fr_vulns (created with the schema above): FedRAMP vulnerability records
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("113", 113);
  // v114: fr_cpo (created with the schema above): the FedRAMP Certification Package Overview's entered fields
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("114", 114);
  // v115: a FedRAMP vulnerability record's explicit link to a POA&M item
  add("fr_vulns", { poam_id: "INTEGER" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("115", 115);
  // v116: the tests and evidence recorded with a KSI response (for the Security Decision Record), as JSON
  add("fr_responses", { tests: "TEXT NOT NULL DEFAULT '[]'", evidence: "TEXT NOT NULL DEFAULT '[]'" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("116", 116);
  // v117: account_requests (created with the schema above): requests for an account from the sign-in page
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("117", 117);
  // v118: accred_items (created with the schema above): accreditation program workflows
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("118", 118);
  // v119: posture_reports (created with the schema above): posture received from overseen organizations
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("119", 119);
  // v120: A.U.D.I.T. snapshots (audit_imports) replace the retired personnel-snapshot integration. Its stored snapshots are
  // deleted with their table, as the owner decided; startup writes the removal to the audit log. The module setting follows
  // the new name.
  if (db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'raptor_imports'").get()) {
    const n = (db.prepare("SELECT COUNT(*) AS n FROM raptor_imports").get() as { n: number }).n;
    db.exec("DROP TABLE raptor_imports");
    db.prepare("INSERT INTO settings(key, value) VALUES ('retired_snapshots_removed', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(n));
  }
  {
    const off = db.prepare("SELECT value FROM settings WHERE key = 'modules_off'").get() as { value: string } | undefined;
    if (off?.value.includes('"raptor"')) db.prepare("UPDATE settings SET value = ? WHERE key = 'modules_off'").run(off.value.replace('"raptor"', '"audit"'));
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("120", 120);
  // v121: posture_sources (created with the schema above): posture reports pulled from overseen installations
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("121", 121);
  // v122: posture reports passed on inside another organization's report
  add("posture_reports", { came_through: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("122", 122);
  // v123: posture_expected (created with the schema above): organizations expected to report, and how often
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("123", 123);
  // v124: find the latest audit entry of a kind (such as the last posture report produced) without reading the whole log
  db.exec("CREATE INDEX IF NOT EXISTS audit_action ON audit_log(action, id)");
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("124", 124);
  // v125: posture_keys (created with the schema above): public keys trusted to sign posture reports
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("125", 125);
  // v126: when a directive was passed on to the organizations below, so only those are expected back in their reports
  add("directives", { passed_on_at: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("126", 126);
  // v127: directives pulled from the organization above's RAMP say where they came from
  add("directives", { received_from: "TEXT", received_at: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("127", 127);
  // v128: a directive the organization above closed or rescinded, learned on the daily pull (closed here by a person)
  add("directives", { closed_above_at: "TEXT", closed_above_note: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("128", 128);
  // v129: indexes on the columns read per system or per parent record. Without them every system's figures scanned
  // whole tables, so organization-wide pages slowed with the square of the number of systems.
  db.exec(SCALE_INDEXES.map(([t, c]) => `CREATE INDEX IF NOT EXISTS ix_${t}_${c} ON ${t}(${c});`).join("\n"));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("129", 129);
  // v130: a POA&M risk acceptance has an expiry (at most a year, as for the risk register) and records who accepted it and when
  add("poam_items", { accepted_by: "INTEGER", accepted_at: "TEXT", acceptance_expires: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("130", 130);
  // v131: POA&M items and artifacts looked up by system and control, for the findings and evidence counts on the
  // organization-wide pages (tests/integration/db-indexes.test.ts checks both are used)
  db.exec(SYSTEM_CONTROL_INDEXES.map((t) => `CREATE INDEX IF NOT EXISTS ix_${t}_system_control ON ${t}(system_id, control_id);`).join("\n"));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("131", 131);
  // v132: penetration tests and red team exercises with their findings (CA-8) (tables and indexes are created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("132", 132);
  // v133: incident response tests and exercises (IR-3) (table and index are created by SCHEMA)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("133", 133);
  // v134: a web or database STIG checklist's site and instance, so each instance on a host keeps its own current checklist
  add("stig_checklists", { target: "TEXT NOT NULL DEFAULT ''" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("134", 134);
  // v135: a completed CMMC assessment records how long its record and cited evidence are kept, and which artifacts, so
  // reopening it can't release them. Existing completed CMMC assessments get theirs from what they cite now.
  if (!cols("fw_assessments").has("retain_until")) {
    add("fw_assessments", { retain_until: "TEXT", retained_artifacts: "TEXT NOT NULL DEFAULT '[]'" });
    db.exec(`UPDATE fw_assessments SET retain_until = date(COALESCE(status_date, assessed_on), '+6 years'),
      retained_artifacts = COALESCE((SELECT json_group_array(DISTINCT CAST(j.value AS INTEGER)) FROM fw_results r, json_each(r.artifact_ids) j WHERE r.assessment_id = fw_assessments.id), '[]')
      WHERE status = 'Completed' AND target LIKE 'cmmc-%' AND COALESCE(status_date, assessed_on) IS NOT NULL`);
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("135", 135);
  // v136: external C3PAO or DIBCAC assessor accounts (fw_assessors is created with the schema above). Such an account can
  // never hold a system or unit role, whichever path grants it (by hand, a roster import, an access request or SSO).
  add("users", { external_org: "TEXT" });
  db.exec(`CREATE TRIGGER IF NOT EXISTS system_roles_no_external BEFORE INSERT ON system_roles
      WHEN (SELECT external_org FROM users WHERE id = NEW.user_id) IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'An external assessor account can hold no system role.'); END;
    CREATE TRIGGER IF NOT EXISTS org_roles_no_external BEFORE INSERT ON org_roles
      WHEN (SELECT external_org FROM users WHERE id = NEW.user_id) IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'An external assessor account can hold no unit role.'); END;`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("136", 136);
  // v137: CMMC Assessment Process milestones (fw_cap, created with the schema above)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("137", 137);
  // v138: who issued a loaded profile edition (a code from ISSUING_ORGS; null when not recorded). When the column is
  // first added, editions of families the app knows take that family's issuer; nothing else changes.
  if (!cols("profiles").has("issuer")) {
    add("profiles", { issuer: "TEXT" });
    const fill = db.prepare("UPDATE profiles SET issuer = ? WHERE family = ? AND issuer IS NULL");
    for (const k of KNOWN_FAMILIES) fill.run(k.issuer, k.family);
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("138", 138);
  // v139: when an administrator last checked a loaded edition against its source (null until someone records it)
  add("profiles", { last_reviewed: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("139", 139);
  // v140: the agency a system supports (an agency code from ISSUING_ORGS, or "N/A"); null for a system registered before
  // the question was asked, until someone answers it on the Prepare step.
  add("systems", { supported_agency: "TEXT" });
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("140", 140);
  // v141: an implementation statement copied from another system ("system:12") or from the organization's standard
  // statements ("org", org_statements created with the schema above) says where it came from and when, until someone
  // reviews it for this system. A statement that then changes is no longer that copy, so the mark goes with it,
  // whichever path changed it (the control's page, an import, a redaction). Copying sets the mark in a second
  // statement, after the text, so this does not undo it.
  add("system_controls", { copied_from: "TEXT", copied_at: "TEXT" });
  db.exec(`CREATE TRIGGER IF NOT EXISTS system_controls_copy_changed AFTER UPDATE OF impl_statement ON system_controls
      WHEN OLD.copied_from IS NOT NULL AND NEW.impl_statement IS NOT OLD.impl_statement
      BEGIN UPDATE system_controls SET copied_from = NULL, copied_at = NULL WHERE system_id = NEW.system_id AND control_id = NEW.control_id; END;`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("141", 141);
  // v142: the directory entry (LDAP DN) an account signs in through; null for local accounts. One account per entry.
  add("users", { ldap_dn: "TEXT" });
  // Unique ignoring case, as an index on lower() so PostgreSQL would accept it too.
  db.exec("DROP INDEX IF EXISTS users_ldap_dn; CREATE UNIQUE INDEX IF NOT EXISTS users_ldap_dn_lower ON users(lower(ldap_dn)) WHERE ldap_dn IS NOT NULL;");
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("142", 142);
  // v143: what an authorization rested on, kept as it stood (ato-baseline-core.ts), to list the changes since. One per
  // decision; taken when the AO decides, or later by hand for a decision made before this version ("recorded_late").
  db.exec(`CREATE TABLE IF NOT EXISTS ato_baselines (
    id INTEGER PRIMARY KEY,
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    authorization_id INTEGER NOT NULL UNIQUE REFERENCES authorizations(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    recorded_late INTEGER NOT NULL DEFAULT 0,
    taken_by INTEGER,
    taken_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS ato_baselines_system ON ato_baselines(system_id);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("143", 143);
  // v144: system templates, a saved control selection (and, if chosen, statements) to start new systems from
  // (system-template-core.ts). The source system may be deleted later; the template keeps its own copy.
  db.exec(`CREATE TABLE IF NOT EXISTS system_templates (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    control_rev TEXT NOT NULL,
    baseline TEXT,
    data TEXT NOT NULL,
    source_system_id INTEGER REFERENCES systems(id) ON DELETE SET NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS system_templates_name ON system_templates(lower(name));`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("144", 144);
  // v145: threat model worksheets (threat-model-core.ts): a model per method, its entries, and the risk each became.
  db.exec(`CREATE TABLE IF NOT EXISTS threat_models (
    id INTEGER PRIMARY KEY,
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    method TEXT NOT NULL,
    title TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT '',
    stage_notes TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'Draft',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS threat_models_system ON threat_models(system_id);
  CREATE TABLE IF NOT EXISTS threat_entries (
    id INTEGER PRIMARY KEY,
    model_id INTEGER NOT NULL REFERENCES threat_models(id) ON DELETE CASCADE,
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    parent_id INTEGER,
    gate TEXT NOT NULL DEFAULT 'OR',
    element TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    threat TEXT NOT NULL,
    attack_id TEXT NOT NULL DEFAULT '',
    likelihood TEXT NOT NULL DEFAULT '',
    impact TEXT NOT NULL DEFAULT '',
    dread TEXT NOT NULL DEFAULT '',
    mitigation TEXT NOT NULL DEFAULT '',
    controls TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Open',
    risk_id INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS threat_entries_model ON threat_entries(model_id);
  CREATE INDEX IF NOT EXISTS threat_entries_system ON threat_entries(system_id);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("145", 145);
  // v146: two-factor sign-in with an authenticator app (totp-core.ts, mfa.ts): the account's shared secret once turned on,
  // the last time step used (a code can't be replayed), single-use recovery codes, and the half-done sign-ins waiting
  // for a code (a password alone never makes a session for an account with two-factor on).
  add("users", { totp_secret: "TEXT", totp_enabled_at: "TEXT", totp_last_step: "INTEGER" });
  db.exec(`CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS mfa_recovery_codes_user ON mfa_recovery_codes(user_id);
  CREATE TABLE IF NOT EXISTS mfa_challenges (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    via TEXT NOT NULL,
    setup_secret TEXT,
    codes TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL
  );`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("146", 146);
  // v147: statements read from a Word SSP uploaded to a system (ssp-docx-core.ts), offered on the copy page until removed.
  // The file itself is not kept: only its name, fingerprint and the statements found, by control.
  db.exec(`CREATE TABLE IF NOT EXISTS ssp_imports (
    id INTEGER PRIMARY KEY,
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    rev TEXT NOT NULL,
    statements TEXT NOT NULL,
    report TEXT NOT NULL DEFAULT '{}',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS ssp_imports_system ON ssp_imports(system_id);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("147", 147);
  // v148: required training and qualifications (training-core.ts): the courses, who each applies to, and each person's
  // completions (kept as history: the latest decides).
  db.exec(`CREATE TABLE IF NOT EXISTS training_courses (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'Awareness',
    months_valid INTEGER NOT NULL DEFAULT 12,
    audience TEXT NOT NULL DEFAULT '[]',
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS training_courses_name ON training_courses(lower(name));
  CREATE TABLE IF NOT EXISTS training_records (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES training_courses(id) ON DELETE CASCADE,
    completed_on TEXT NOT NULL,
    expires_on TEXT,
    reference TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS training_records_user ON training_records(user_id, course_id);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("148", 148);
  // v149: audit record reviews (AU-6, audit-review-core.ts): who reviewed which range of the audit log, the chain head
  // they saw, and what they found.
  db.exec(`CREATE TABLE IF NOT EXISTS audit_reviews (
    id INTEGER PRIMARY KEY,
    reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewer TEXT NOT NULL,
    from_id INTEGER,
    to_id INTEGER NOT NULL,
    entries INTEGER NOT NULL DEFAULT 0,
    notable INTEGER NOT NULL DEFAULT 0,
    counts TEXT NOT NULL DEFAULT '{}',
    chain_ok INTEGER NOT NULL DEFAULT 0,
    head_hash TEXT,
    notes TEXT NOT NULL DEFAULT '',
    follow_up TEXT NOT NULL DEFAULT '',
    reviewed_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("149", 149);
  // v150: saved report views (report-core.ts): a person's report builder settings, private or shared with everyone.
  db.exec(`CREATE TABLE IF NOT EXISTS saved_views (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    spec TEXT NOT NULL,
    shared INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS saved_views_owner ON saved_views(owner_id);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("150", 150);
  // v151: a new installation starts with the package readiness gate on (an authorization package can't go to review
  // while a required check fails); an existing one keeps what it had, which was off unless an administrator set it.
  const v = Number((db.prepare("SELECT value FROM settings WHERE key = 'schema_version'").get() as { value: string }).value);
  if (v < 151 && !db.prepare("SELECT 1 FROM settings WHERE key = 'readiness_gate'").get()) {
    const fresh = !db.prepare("SELECT 1 FROM users LIMIT 1").get();
    db.prepare("INSERT INTO settings(key, value) VALUES ('readiness_gate', ?)").run(fresh ? "1" : "0");
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("151", 151);
  // v152: collaboration tools (collab.ts): Jira, ServiceNow, Teams and SharePoint connections an administrator sets up
  // (off until turned on; settings name RMF_INTEG_ variables, never secrets), and the tickets or files linked to RAMP
  // records (a POA&M item, a change request or an artifact), one per record and connection.
  db.exec(`CREATE TABLE IF NOT EXISTS collab_targets (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    name TEXT NOT NULL UNIQUE,
    config TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 0,
    last_test_at TEXT,
    last_result TEXT,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS collab_links (
    id INTEGER PRIMARY KEY,
    target_id INTEGER NOT NULL REFERENCES collab_targets(id) ON DELETE CASCADE,
    system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    record_type TEXT NOT NULL,
    record_id INTEGER NOT NULL,
    ext_id TEXT NOT NULL,
    ext_key TEXT NOT NULL,
    ext_url TEXT,
    ext_status TEXT,
    ext_state TEXT,
    ext_approval TEXT,
    synced_at TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(target_id, record_type, record_id)
  );
  CREATE INDEX IF NOT EXISTS collab_links_record ON collab_links(record_type, record_id);
  CREATE INDEX IF NOT EXISTS collab_links_system ON collab_links(system_id, record_type);`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run("152", 152);
}

/** Tables indexed on (system_id, control_id) in v131. */
export const SYSTEM_CONTROL_INDEXES = ["poam_items", "artifacts"];

/** Table and column of each index added in v129 (tests/integration/db-indexes.test.ts checks every one is used). */
export const SCALE_INDEXES: [string, string][] = [
  ["poam_items", "system_id"],
  ["poam_items", "assessment_id"],
  ["poam_milestones", "poam_id"],
  ["poam_closures", "poam_id"],
  ["assessments", "system_id"],
  ["evidence_requests", "system_id"],
  ["access_requests", "system_id"],
  ["access_requests", "user_id"],
  ["components", "system_id"],
  ["artifacts", "system_id"],
  ["artifacts", "poam_id"],
  ["workflows", "system_id"],
  ["authorizations", "system_id"],
  ["risk_assessments", "system_id"],
  ["change_requests", "system_id"],
  ["incidents", "system_id"],
  ["incident_events", "incident_id"],
  ["contingency_functions", "system_id"],
  ["contingency_tests", "system_id"],
  ["external_providers", "system_id"],
  ["suppliers", "system_id"],
  ["integ_connectors", "system_id"],
  ["integ_runs", "connector_id"],
  ["integ_assets", "system_id"],
  ["integ_asset_ids", "asset_id"],
  ["integ_findings", "system_id"],
  ["integ_findings", "poam_id"],
  ["integ_obs", "connector_id"],
  ["integ_evidence", "system_id"],
  ["scan_hosts", "import_id"],
  ["review_events", "review_id"],
  ["sbom_documents", "component_id"],
  ["reciprocity", "system_id"],
  ["contract_systems", "system_id"],
  ["profile_assessments", "system_id"],
  ["lib_evidence", "system_id"],
  ["profile_applicability", "system_id"],
  ["package_log", "system_id"],
  ["emass_push_log", "system_id"],
  ["emass_file_imports", "system_id"],
  ["account_requests", "system_id"],
  ["systems", "org_unit_id"],
  ["system_roles", "user_id"],
  ["org_roles", "user_id"],
  ["sessions", "user_id"],
  ["api_tokens", "user_id"],
  ["audit_log", "user_id"],
  ["role_appointments", "user_id"],
];

export function db(): DatabaseSync {
  const g = globalThis as G;
  if (!g.__rmfDb) { g.__rmfDb = open(); g.__rmfSchema = SCHEMA; }
  else if (g.__rmfSchema !== SCHEMA) {
    // Hot reload in development brought a newer schema: apply it to the open connection.
    g.__rmfDb.exec(SCHEMA); migrate(g.__rmfDb); g.__rmfSchema = SCHEMA;
  }
  return g.__rmfDb;
}

type Param = string | number | null | bigint | Uint8Array;
export type Row = Record<string, unknown>;

/**
 * Prepared statements, kept per connection and reused: the organization-wide pages run the same few hundred queries
 * for every system, and preparing each again cost more than running it. Bounded (least recently used goes first), since
 * some SQL is built with a list of placeholders. SQLite recompiles a kept statement itself after a schema change.
 */
const STMT_MAX = 2000;
const stmts = new WeakMap<DatabaseSync, Map<string, StatementSync>>();
function stmt(sql: string): StatementSync {
  const d = db();
  let m = stmts.get(d);
  if (!m) { m = new Map(); stmts.set(d, m); }
  let s = m.get(sql);
  if (s) { m.delete(sql); m.set(sql, s); return s; }
  s = d.prepare(sql);
  m.set(sql, s);
  if (m.size > STMT_MAX) m.delete(m.keys().next().value!);
  return s;
}

// RMF_SQL_PROFILE=1 (performance work only): time each statement and print the costliest when the process exits.
const prof = process.env.RMF_SQL_PROFILE === "1" ? new Map<string, { n: number; ms: number }>() : null;
if (prof) process.on("exit", () => {
  const top = [...prof].sort((a, b) => b[1].ms - a[1].ms).slice(0, 25);
  console.error(top.map(([sql, x]) => `${x.ms.toFixed(0).padStart(7)} ms ${String(x.n).padStart(7)}x  ${sql.replace(/\s+/g, " ").slice(0, 220)}`).join("\n"));
});
function timed<R>(sql: string, f: () => R): R {
  if (!prof) return f();
  const t = performance.now(), r = f(), x = prof.get(sql) ?? { n: 0, ms: 0 };
  x.n++; x.ms += performance.now() - t; prof.set(sql, x);
  return r;
}

export function all<T = Row>(sql: string, ...params: Param[]): T[] {
  return timed(sql, () => stmt(sql).all(...params) as T[]);
}
export function get<T = Row>(sql: string, ...params: Param[]): T | undefined {
  return timed(sql, () => stmt(sql).get(...params) as T | undefined);
}
export function run(sql: string, ...params: Param[]) {
  return timed(sql, () => stmt(sql).run(...params));
}
export function tx<T>(fn: () => T): T {
  const d = db();
  if (d.isTransaction) return fn(); // nested: the outer transaction commits or rolls back
  d.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    d.exec("COMMIT");
    return r;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

/*
 * The asynchronous database API (PostgreSQL plan, phase 2). Every PostgreSQL client is asynchronous, so code moves from
 * all/get/run/tx above to q.all/q.get/q.run/q.tx, module by module; tests/db-async.test.ts counts what is left. On
 * SQLite these answer at once, with the same results as the synchronous calls.
 */
export const q = {
  all: async <T = Row>(sql: string, ...params: Param[]): Promise<T[]> => all<T>(sql, ...params),
  get: async <T = Row>(sql: string, ...params: Param[]): Promise<T | undefined> => get<T>(sql, ...params),
  run: async (sql: string, ...params: Param[]) => run(sql, ...params),
  tx: txAsync,
};

/**
 * A transaction whose body is asynchronous. On SQLite there is one connection, so the body may await only the database
 * (q.*): those answers come back before the server turns to any other request, which keeps other requests' statements
 * out of this transaction. A body that waits on anything else (the network, a timer, a file) would let them in, so it
 * is rolled back with an error instead, which tests catch. On PostgreSQL each transaction will have its own connection.
 */
async function txAsync<T>(fn: () => Promise<T>): Promise<T> {
  const d = db();
  if (d.isTransaction) return fn(); // nested: the outer transaction commits or rolls back
  d.exec("BEGIN IMMEDIATE");
  let escaped = false;
  const watch = setImmediate(() => { escaped = true; });
  try {
    const r = await fn();
    if (escaped) throw new Error("A database transaction waited on something other than the database, so other requests could have run inside it. It was rolled back: do that work before or after the transaction.");
    d.exec("COMMIT");
    return r;
  } catch (e) {
    if (d.isTransaction) d.exec("ROLLBACK");
    throw e;
  } finally {
    clearImmediate(watch);
  }
}

export function getSetting(key: string): string | undefined {
  return get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key)?.value;
}
export function setSetting(key: string, value: string) {
  run("INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
}
