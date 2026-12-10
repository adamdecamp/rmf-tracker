// Timing of the organization-wide pages' work at a large organization's size (not run in CI):
//   node --experimental-strip-types --no-warnings --import ./tests/harness/register.mjs tests/perf/scale.perf.ts [systems] [only these steps, a regular expression]
// Each system gets the moderate baseline with controls in varied states and fifteen POA&M items, as in
// `CHECK_SCALE=N pnpm check:pages`, which times the pages themselves.
import { run, tx } from "../../src/lib/db.ts";
import { applyBaseline } from "../../src/lib/systems.ts";
import { user, system, unit } from "../integration/fixtures.ts";

const N = Number(process.argv[2] || 300);
const only = process.argv[3] ? new RegExp(process.argv[3], "i") : null; // a second argument times only the matching steps
const t = (label: string, f: () => unknown) => { if (only && !only.test(label)) return; const s = performance.now(); f(); console.log(`${label.padEnd(44)} ${(performance.now() - s).toFixed(0).padStart(6)} ms`); };

const admin = user({ admin: true });
const units = Array.from({ length: 10 }, (_, i) => unit(`PERF Unit ${i + 1}`));
const IMPL = ["Implemented", "Implemented", "Implemented", "Partially Implemented", "Planned", "Not Applicable"], ASSESS = ["Satisfied", "Satisfied", "Other Than Satisfied", "Not Assessed"];
const SEV = ["Very Low", "Low", "Moderate", "High", "Very High"], ST = ["Open", "Open", "Ongoing", "Risk Accepted", "Completed"];
const ids: number[] = [];
const s0 = performance.now();
for (let i = 0; i < N; i++) {
  const id = system(`PERF Scale System ${i + 1}`, units[i % 10]);
  run("UPDATE systems SET conf = 'Moderate', integ = 'Moderate', avail = 'Low', control_rev = 'rev5', ato_status = ?, ato_expiration = ? WHERE id = ?", i % 7 ? "ATO" : "Not Authorized", i % 7 ? `2027-${String((i % 12) + 1).padStart(2, "0")}-15` : null, id);
  applyBaseline(id, "nist-moderate");
  run(`UPDATE system_controls SET impl_status = CASE (rowid % 6) ${IMPL.map((v, k) => `WHEN ${k} THEN '${v}'`).join(" ")} END,
    assess_status = CASE (rowid % 4) ${ASSESS.map((v, k) => `WHEN ${k} THEN '${v}'`).join(" ")} END,
    last_assessed = CASE WHEN rowid % 4 = 3 THEN NULL ELSE date('now', '-' || (rowid % 500) || ' days') END WHERE system_id = ?`, id);
  for (let k = 0; k < 15; k++) run("INSERT INTO poam_items(system_id, control_id, weakness, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?)",
    id, ["ac-2", "si-2", "cm-6", "ra-5", "au-6"][k % 5], `Perf weakness ${k + 1}`, SEV[(i + k) % 5], ST[(i + k) % 5], `2027-0${(k % 9) + 1}-01`);
  // Five scanned hosts with twenty findings each, and two STIG checklists, so the scan and STIG summaries have work to do.
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'perf.nessus', ?, 5)", id, `sha-perf-${id}`).lastInsertRowid);
  for (let h = 0; h < 5; h++) {
    const hid = Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, ip, scan_end, credentialed) VALUES (?,?,?,?,?,datetime('now', ?),1)", imp, id, `host${h}`, `host${h}`, `10.${i % 250}.0.${h}`, `-${(i + h) % 40} days`).lastInsertRowid);
    // Plugin output, synopsis and solution about as long as Nessus's.
    for (let k = 0; k < 20; k++) run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen, cves, synopsis, solution, output) VALUES (?,?,?,?,?,date('now', ?),?,?,?,?)", hid, 10000 + k, `Perf plugin ${k}${k === 7 ? " Unsupported Version Detection" : ""}`, k % 5, ["high", "medium", "low"][k % 3], `-${(k * 7) % 90} days`,
      k % 4 ? "[]" : JSON.stringify([`CVE-2024-${1000 + k}`]), "The remote host is affected by a vulnerability. ".repeat(3), "Apply the vendor's latest security update. ".repeat(4), `  Path : C:\Windows\System32\perf${k}.dll
  Installed version : 10.0.${k}
  Fixed version : 10.0.${k + 1}
`.repeat(25));
  }
  for (let c = 0; c < 2; c++) run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1, not_reviewed) VALUES (?,?,?,'PERF STIG','CKLB','p.cklb',?,?,?)", id, `host${c}`, `PERF_${c}`, `sha-perf-stig-${id}-${c}`, (i + c) % 3, c * 4);
  ids.push(id);
}
console.log(`${N} systems seeded in ${((performance.now() - s0) / 1000).toFixed(1)} s`);

const { visibleSystems, portfolio, portfolioRows } = await import("../../src/lib/portfolio.ts");
const { posture } = await import("../../src/lib/conmon.ts");
const { catoPicture } = await import("../../src/lib/cato.ts");
const { orgMetrics } = await import("../../src/lib/metrics.ts");
const { myQueue } = await import("../../src/lib/systems.ts");
const { directiveList } = await import("../../src/lib/directives.ts");
const { certsAcross } = await import("../../src/lib/certs.ts");
const { facilitiesAcross } = await import("../../src/lib/facility.ts");
const { cciMap } = await import("../../src/lib/stig.ts");
const { ztData } = await import("../../src/lib/zt.ts");
const { outboundNeeds } = await import("../../src/lib/hosts.ts");
const { catalogMetas } = await import("../../src/lib/catalog.ts");
const { gatherReminders, previewDigests } = await import("../../src/lib/reminders.ts");
const { buildPostureReport } = await import("../../src/lib/posture-report.ts");
const { orgPoamItems, readFilter, applyFilter } = await import("../../src/lib/poam-org.ts");
const { csvRow: portfolioCsvRow } = await import("../../src/lib/portfolio.ts");
const { search } = await import("../../src/lib/search.ts");
const { orgBatch } = await import("../../src/lib/org-batch.ts");
const { recordSnapshot } = await import("../../src/lib/conmon.ts");
const { moduleAttention } = await import("../../src/lib/attention.ts");
const { enabledModules } = await import("../../src/lib/modules.ts");
// What the app layout reads on every page: the waiting-on count and My work's attention count.
const { closuresWaitingOn } = await import("../../src/lib/sod.ts");
const { changesWaitingOn } = await import("../../src/lib/changes.ts");
const { evidenceWaitingOn } = await import("../../src/lib/evidence.ts");
const { mentionsFor } = await import("../../src/lib/comments.ts");
const { accessWaitingOn } = await import("../../src/lib/access.ts");
const { libraryWaitingOn } = await import("../../src/lib/lib-evidence.ts");
const { assessmentsToReview } = await import("../../src/lib/profile-assess.ts");
const { myWork } = await import("../../src/lib/assign.ts");

for (const pass of [1, 2]) {
  console.log(`-- pass ${pass}`);
  t("visibleSystems", () => visibleSystems(admin));
  t("portfolio (dashboard)", () => portfolio(admin));
  t("moduleAttention (dashboard)", () => moduleAttention(admin, enabledModules()));
  t("portfolioRows (portfolio page)", () => portfolioRows(admin));
  t("myQueue", () => myQueue(admin.id, true));
  t("app layout (every page)", () => {
    const ev = evidenceWaitingOn(admin), a = accessWaitingOn(admin), l = libraryWaitingOn(admin);
    return myQueue(admin.id, true).length + closuresWaitingOn(admin).length + changesWaitingOn(admin).length + ev.toAnswer.length + ev.toReview.length + mentionsFor(admin).length
      + a.asSupervisor.length + a.asApprover.length + l.mappings.length + l.evidence.length + assessmentsToReview(admin).length + myWork(admin).attention;
  });
  t("directiveList", () => directiveList(admin));
  t("certsAcross", () => certsAcross(admin));
  t("facilitiesAcross", () => facilitiesAcross(admin));
  t(`posture x ${N} (conmon)`, () => { for (const id of ids) posture(id); });
  t(`posture x ${N} in orgBatch (conmon page)`, () => orgBatch(() => { for (const id of ids) posture(id); }));
  t(`catoPicture x ${N} (conmon)`, () => { for (const id of ids) catoPicture(id); });
  t("orgMetrics (metrics page)", () => orgMetrics(admin, null, false));
  t("cciMap", () => cciMap());
  t("ztData", () => ztData());
  t("outboundNeeds", () => outboundNeeds());
  t("catalogMetas", () => catalogMetas());
  // Daily and monthly jobs, reports and exports that read every system.
  t("gatherReminders (daily job)", () => gatherReminders());
  t("previewDigests", () => previewDigests());
  t("buildPostureReport (systems, directives)", () => buildPostureReport(admin, { unit: null, fismaOnly: false, systems: true, directives: true }));
  t("orgPoamItems + filter (POA&M export)", () => applyFilter(orgPoamItems(admin, null), readFilter({}), new Date().toISOString().slice(0, 10)));
  t("portfolio CSV rows", () => portfolioRows(admin).map(portfolioCsvRow));
  t("search 'weakness'", () => search(admin, ["weakness"]));
  t("search 'CS12'", () => search(admin, ["CS12"]));
  t(`recordSnapshot x ${N} in one transaction (hourly job)`, () => tx(() => { for (const id of ids) recordSnapshot(id); }));
}
