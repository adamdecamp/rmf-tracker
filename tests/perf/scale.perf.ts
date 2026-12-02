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
const { recordSnapshot } = await import("../../src/lib/conmon.ts");

for (const pass of [1, 2]) {
  console.log(`-- pass ${pass}`);
  t("visibleSystems", () => visibleSystems(admin));
  t("portfolio (dashboard)", () => portfolio(admin));
  t("portfolioRows (portfolio page)", () => portfolioRows(admin));
  t("myQueue", () => myQueue(admin.id, true));
  t("directiveList", () => directiveList(admin));
  t("certsAcross", () => certsAcross(admin));
  t("facilitiesAcross", () => facilitiesAcross(admin));
  t(`posture x ${N} (conmon)`, () => { for (const id of ids) posture(id); });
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
