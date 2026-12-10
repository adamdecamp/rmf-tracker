// Setup for the page check (scripts/page-check/run.mjs), run against a temporary data directory (RMF_DATA_DIR): one
// account per role on synthetic systems, and a session for each written to E2E_DIR/sessions.json. No passwords: each
// account gets a placeholder hash and signs in only through the session made here. All data is synthetic.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const E = process.env.E2E_DIR!;
const lib = (m: string) => import(pathToFileURL(path.resolve("src/lib", m)).href);
const { get, run, setSetting, tx } = await lib("db.ts");
const { saveDirective, assignSystems } = await lib("directives.ts");

setSetting("org_name", "CHECK Pages Organization");
const mk = (username: string, admin: boolean) => {
  run("INSERT OR IGNORE INTO users(username, display_name, password_hash, is_admin) VALUES (?,?,?,?)", username, `Check ${username}`, "not-a-real-hash", admin ? 1 : 0);
  return get("SELECT * FROM users WHERE username = ?", username);
};
const users = { admin: mk("check-admin", true), isso: mk("check-isso", false), issm: mk("check-issm", false), sca: mk("check-sca", false), ao: mk("check-ao", false), none: mk("check-no-role", false), c3pao: mk("check-c3pao", false) };
// An external C3PAO assessor: reaches only the assessment assigned to it below, through /c3pao.
run("UPDATE users SET external_org = 'CHECK C3PAO' WHERE id = ?", users.c3pao.id);
const sys = (name: string, acronym: string, ccp: number, rev: string) =>
  Number(run("INSERT INTO systems(name, acronym, description, system_type, is_ccp, control_rev) VALUES (?,?,?,?,?,?)", name, acronym, `${name} (check data)`, ccp ? "Common Control Provider" : "Major Application", ccp, rev).lastInsertRowid);
const systems = [sys("CHECK Mission Application", "CMA", 0, "rev5"), sys("CHECK Common Services", "CCS", 1, "rev5"), sys("CHECK Legacy System", "CLS", 0, "rev4")];
for (const s of systems) for (const [who, role] of [["admin", "SO"], ["isso", "ISSO"], ["issm", "ISSM"], ["sca", "SCA"], ["ao", "AO"]] as const)
  run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", s, users[who].id, role);
const d = saveDirective(users.admin, null, { number: "CHECK TASKORD 1", kind: "TASKORD", title: "Check order", issuer: "CHECK JFHQ", issued_on: "2026-12-01", ack_due: "2026-12-05", comply_due: "2027-01-31", report_due: null, actions: "Patch it", reference: "", controls: "SI-2", pkg_query: "", pkg_versions: "" });
assignSystems(users.admin, d, systems);
// DHS 4300A baselines on the Rev. 5 systems, so control pages render DHS's card: the mission system on Moderate, Common
// Services moved from Moderate to High (which keeps AC-2(5), the control DHS took out of High). expect.json names pages
// the crawl must load as the admin and text each must contain (the card's level, values, core marking and removal note) or
// must not (the legacy system, on Rev. 4 Low, gets no DHS card).
(await lib("catalog.ts")).ensureCatalog();
const { applyBaseline: apply } = await lib("systems.ts");
apply(systems[0], "dhs-moderate");
apply(systems[1], "dhs-moderate"); apply(systems[1], "dhs-high");
apply(systems[2], "rev4-low");
// A fourth system on CMS ARS Moderate with the HVA overlay, held by the admin, for the CMS card.
const cmsSys = sys("CHECK CMS System", "CCMS", 0, "rev5");
run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", cmsSys, users.admin.id, "SO");
apply(cmsSys, "cms-moderate");
(await lib("systems.ts")).applyOverlay(cmsSys, "cms-hva");
// An assessment on the CMS system, for the SAP: two controls in scope, one assessed recently, ending a year out.
run("UPDATE system_controls SET last_assessed = date('now', '-10 days'), assess_frequency_days = 30 WHERE system_id = ? AND control_id = 'ac-2'", cmsSys);
run("INSERT INTO assessments(system_id, name, kind, start_date, end_date, control_ids) VALUES (?, 'CHECK CMS assessment', 'Annual', date('now'), date('now', '+1 year'), ?)", cmsSys, JSON.stringify(["ac-2", "ac-3"]));
// A Level 2 (C3PAO) assessment on the mission system with one result, its evidence, and the external assessor assigned.
const fwAid = Number(run("INSERT INTO fw_assessments(system_id, target, name, scope, created_by) VALUES (?, 'cmmc-l2-c3pao', 'CHECK C3PAO assessment', 'CHECK enclave', ?)", systems[0], users.admin.id).lastInsertRowid);
const fwArt = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'CHECK access policy', 'Policy', 'policy.pdf', 'check-policy.pdf', 'application/pdf', 1, 'ab')", systems[0]).lastInsertRowid);
run("INSERT INTO fw_results(assessment_id, req_id, result, artifact_ids) VALUES (?, 'AC.L2-3.1.1', 'MET', ?)", fwAid, JSON.stringify([fwArt]));
run("INSERT INTO fw_assessors(assessment_id, user_id, added_by) VALUES (?,?,?)", fwAid, users.c3pao.id, users.admin.id);
run("INSERT INTO fw_cap(assessment_id, key, planned_on, done_on, owner) VALUES (?, 'request', NULL, date('now', '-30 days'), 'CHECK ISSM'), (?, 'plan', date('now', '-1 day'), NULL, 'CHECK lead')", fwAid, fwAid);
fs.writeFileSync(path.join(E, "expect.json"), JSON.stringify([
  { who: "c3pao", path: "/c3pao", has: ["Your assessments", "CHECK C3PAO assessment", "CHECK Mission Application"], lacks: ["Dashboard", "Systems"] },
  { who: "c3pao", path: `/c3pao/${fwAid}`, has: ["CHECK enclave", "CHECK access policy", "Save results", "Assessment process", "Plan and prepare the assessment", "Save milestones", "Evidence package (ZIP)", "Import results or findings from a spreadsheet"] },
  { who: "c3pao", path: `/c3pao/${fwAid}/AC.L2-3.1.1`, has: ["CHECK access policy", "Requirement result"] },
  { who: "admin", path: `/systems/${systems[0]}/frameworks/${fwAid}`, has: ["External assessors", "CHECK C3PAO", "results here are read-only for staff", "Assessment process", "1 overdue", "CHECK lead", "C3PAO evidence package"], lacks: ["Save results"] },
  { who: "admin", path: `/systems/${systems[0]}/frameworks/scope?level=1&guide=specialized-assets`, has: ["DoD CMMC Scoping Guide – Level 1", "DoD scoping guide", "Government Furnished Equipment (GFE) has the same meaning", "Note 2: It is recommended that an OSA develop a SSP"] },
  { who: "admin", path: `/systems/${systems[0]}/frameworks/scope?level=2&guide=external-service-provider-considerations`, has: ["DoD CMMC Scoping Guide – Level 2", "Security Protection Asset Examples", "ESPs that are CSPs,", "Use of Enclaves"] },
  { who: "admin", path: `/systems/${systems[0]}/frameworks/scope?level=3`, has: ["No DoD scoping guide for Level 3 is bundled"] },
  { who: "admin", path: `/systems/${systems[0]}/controls/ac-2.3`, has: ["DHS 4300A Moderate", "thirty-five (35) days", "Proposed (new or modified) DHS TIER 1 ODP"] },
  { who: "admin", path: `/systems/${systems[0]}/controls/ac-1`, has: ["DHS 4300A Moderate", "DHS core control:"] },
  { who: "admin", path: `/systems/${systems[1]}/controls/ac-2.5`, has: ["DHS 4300A High", "Not in the DHS High baseline", "DHS removed this control from its baseline:"] },
  { who: "admin", path: `/systems/${systems[2]}/controls/r4_ac-2`, lacks: ["DHS 4300A"] },
  { who: "admin", path: "/catalog/parameters?rev=rev5&family=ac&dhs=moderate", has: ["DHS moderate, Proposed (new or modified) DHS TIER 1 ODP:", "thirty-five (35) days", "Not in the DHS moderate baseline."] },
  { who: "admin", path: "/catalog/parameters?rev=rev5&family=ac", lacks: ["DHS moderate,"] },
  { who: "admin", path: `/systems/${cmsSys}/controls/ac-2.3`, has: ["CMS ARS 5.2 Moderate", "Review: Two (2) Months.", "🄷: thirty (30) days"], lacks: ["Not in the CMS Moderate baseline", "DHS 4300A"] },
  { who: "admin", path: `/systems/${cmsSys}/controls/ac-2`, has: ["CMS ARS 5.2 Moderate", "🅅: twelve (12) hours when users are terminated"] },
  { who: "admin", path: `/systems/${cmsSys}/controls/ac-3.9`, has: ["Not in the CMS Moderate baseline (the ARS marks it HVA)", "HVA overlay: selected."] },
  { who: "admin", path: `/systems/${systems[0]}/controls/ac-2.3`, lacks: ["CMS ARS"] },
  { who: "admin", path: "/catalog/baselines?a=nist-moderate&b=cms-moderate", has: ["Only in NIST SP 800-53B Moderate (0)", "Only in CMS ARS 5.2 Moderate (156)"] },
  { who: "admin", path: `/systems/${cmsSys}/select`, has: ["Assessment frequencies from CMS ARS 5.2", "Set frequencies from CMS ARS 5.2"] },
  { who: "admin", path: `/systems/${cmsSys}/controls`, has: ["CMS ARS 5.2", "Assessed less often than required", "CMS HVA overlay", "(here every 365 days)"], lacks: ["DHS core controls"] },
  { who: "admin", path: `/systems/${cmsSys}/controls?agency=hva`, has: ["HVA", "AC-3(9)"] },
  { who: "admin", path: `/systems/${systems[0]}/controls?agency=core`, has: ["DHS core controls", "Core", "AC-1"], lacks: ["CMS HVA overlay"] },
  { who: "admin", path: `/systems/${systems[2]}/controls`, lacks: ["Assessed less often than required"] },
  { who: "admin", path: `/systems/${cmsSys}/reports/ssp`, has: ["CMS ARS 5.2:", "This system assesses it every 365 days.", "Show the CMS statements"], lacks: ["CMS statement ("] },
  { who: "admin", path: `/systems/${cmsSys}/reports/ssp?values=1`, has: ["CMS statement (🄻 Low", "Hide the CMS statements"] },
  { who: "admin", path: `/systems/${cmsSys}/assess`, has: ["Coming due", "Never assessed", "Controls CMS ARS 5.2 assesses more often than yearly", "Controls due by the end date"], lacks: ["DHS core controls (assessed every year)"] },
  { who: "admin", path: `/systems/${systems[0]}/assess`, has: ["DHS core controls (assessed every year)"], lacks: ["assesses more often than yearly"] },
  { who: "admin", path: `/systems/${systems[2]}/assess`, lacks: ["DHS core controls (assessed every year)", "assesses more often than yearly"] },
  { who: "admin", path: `/systems/${cmsSys}/reports/sap`, has: ["CHECK CMS assessment", "Assessed every (days)", "CMS ARS 5.2", "Next due", "not in this assessment come due by its end date"] },
  { who: "admin", path: "/portfolio", has: ["Control assessments coming due", "Never assessed"] },
  { who: "admin", path: "/metrics", has: ["Controls due for assessment within 30 days"] },
  { who: "admin", path: "/admin/settings", has: ["Remediation timelines (RA-5 d, SI-2)", "DHS 4300A Attachment CC (Moderate, Tier 1 values)", "RA-5 (d) [high-risk vulnerabilities mitigated within thirty (30) days"] },
  { who: "admin", path: "/poam", has: ["Beyond the remediation timeline", "scheduled beyond the remediation timeline"] },
  { who: "admin", path: "/poam?beyond=1", has: ["across systems", "Beyond the remediation timeline"] },
  { who: "admin", path: `/systems/${systems[0]}/controls?evidence=gap`, has: ["Satisfied without current evidence"] },
  { who: "admin", path: `/systems/${systems[0]}/controls?owner=gap`, has: ["Owner can no longer own it"] },
  { who: "admin", path: `/systems/${systems[0]}/poam?own=gap`, has: ["Plan of action"] },
  { who: "admin", path: "/poam?ms=1", has: ["Milestone overdue", "with a milestone overdue"] },
  { who: "admin", path: "/poam?status=accepted&acc=1", has: ["Risk acceptance expired, expiring or without an expiry", "of them expired, expiring or with no expiry"] },
  { who: "admin", path: `/systems/${systems[0]}/controls?finding=untracked`, has: ["Findings", "no open POA&M item"] },
  { who: "admin", path: `/systems/${systems[0]}/controls?plan=nodate`, has: ["Implementation plan", "No planned date"] },
  { who: "admin", path: `/systems/${systems[0]}/controls?inherit=problem`, has: ["Inherited, with a problem at the provider"] },
  { who: "admin", path: `/systems/${systems[0]}/reports/ssp`, has: ["DHS 4300A Attachment CC: Assess: Annually (DHS core control).", "Show the DHS values"] },
  { who: "admin", path: `/systems/${systems[0]}/select`, has: ["Assessment frequencies from DHS 4300A Attachment CC"] },
  { who: "admin", path: "/metrics", has: ["Control baselines", "Systems with a control baseline", "Systems on CMS ARS", "Systems on DHS 4300A", "Controls assessed less often than DHS 4300A or CMS ARS requires"] },
  { who: "admin", path: "/conmon", has: ["Conditions overdue", "Connections without agreement", "STIG CAT I"] },
  { who: "admin", path: `/systems/${systems[0]}/conmon`, has: ["Authorization conditions", "Interconnections", "Conditions of the authorization met", "Interconnection agreements signed"] },
  { who: "admin", path: "/portfolio?bl=cms", has: ["Baselines in use:", "CMS ARS (1)", "CHECK CMS System", "CMS ARS 5.2 Moderate"], lacks: ["CHECK Mission Application"] },
]));
// A bundled profile, so its pages are crawled too: DHS 4300A has family headings, sections and long statements.
const { loadBundled } = await lib("profiles.ts");
loadBundled(users.admin, "dhs-4300a", "13.3");

// CHECK_SCALE=N: a large organization as well, N more systems in ten units, each with the moderate baseline (about 290
// controls in varied states), fifteen POA&M items and a place on the directive. The ISSO holds the first twenty.
const N = Number(process.env.CHECK_SCALE || 0);
if (N > 0) {
  const { applyBaseline } = await lib("systems.ts");
  const units = Array.from({ length: 10 }, (_, i) => Number(run("INSERT INTO org_units(name) VALUES (?)", `CHECK Unit ${i + 1}`).lastInsertRowid));
  const IMPL = ["Implemented", "Implemented", "Implemented", "Partially Implemented", "Planned", "Not Applicable"], ASSESS = ["Satisfied", "Satisfied", "Other Than Satisfied", "Not Assessed"];
  const SEV = ["Very Low", "Low", "Moderate", "High", "Very High"], ST = ["Open", "Open", "Ongoing", "Risk Accepted", "Completed"];
  const big: number[] = [];
  for (let i = 0; i < N; i++) {
    const id = Number(run("INSERT INTO systems(name, acronym, description, system_type, is_ccp, control_rev, conf, integ, avail, org_unit_id, ato_status, ato_expiration) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      `CHECK Scale System ${i + 1}`, `CS${i + 1}`, "Check data", "Major Application", 0, "rev5", "Moderate", "Moderate", "Low", units[i % 10],
      i % 7 === 0 ? "Not Authorized" : "ATO", i % 7 === 0 ? null : `2027-${String((i % 12) + 1).padStart(2, "0")}-15`).lastInsertRowid);
    applyBaseline(id, "nist-moderate");
    run(`UPDATE system_controls SET impl_status = CASE (rowid % 6) ${IMPL.map((v, k) => `WHEN ${k} THEN '${v}'`).join(" ")} END,
      assess_status = CASE (rowid % 4) ${ASSESS.map((v, k) => `WHEN ${k} THEN '${v}'`).join(" ")} END,
      last_assessed = CASE WHEN rowid % 4 = 3 THEN NULL ELSE date('now', '-' || (rowid % 500) || ' days') END WHERE system_id = ?`, id);
    for (let k = 0; k < 15; k++) run("INSERT INTO poam_items(system_id, control_id, weakness, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?)",
      id, ["ac-2", "si-2", "cm-6", "ra-5", "au-6"][k % 5], `Check weakness ${k + 1}`, SEV[(i + k) % 5], ST[(i + k) % 5], `2027-0${(k % 9) + 1}-01`);
    if (i < 20) run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", id, users.isso.id, "ISSO");
    big.push(id);
  }
  assignSystems(users.admin, d, big);
  // Three accounts per system, each the ISSO, ISSM or system owner of one, as a large organization's staff would be.
  tx(() => {
    for (let k = 0; k < N * 3; k++) {
      const id = Number(run("INSERT INTO users(username, display_name, password_hash, is_admin, email) VALUES (?,?,?,0,?)", `check-staff-${k + 1}`, `Check Staff ${k + 1}`, "not-a-real-hash", `check-staff-${k + 1}@example.test`).lastInsertRowid);
      run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", big[k % N], id, ["ISSO", "ISSM", "SO"][Math.floor(k / N) % 3]);
    }
  });
  console.log(`  setup: a large organization of ${N} more systems and ${N * 3} more accounts`);
}

// A session per account, as a sign-in would make (the cookie carries the token; the database keeps its hash).
const sessions: Record<string, string> = {};
for (const [who, u] of Object.entries(users)) {
  const token = crypto.randomBytes(32).toString("base64url");
  run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?,?)", crypto.createHash("sha256").update(token).digest("hex"), u.id, new Date(Date.now() + 8 * 3600_000).toISOString(), new Date().toISOString());
  sessions[who] = token;
}
fs.writeFileSync(path.join(E, "sessions.json"), JSON.stringify(sessions));
console.log(`  setup: ${Object.keys(users).length} accounts, ${systems.length} systems, 1 directive`);
