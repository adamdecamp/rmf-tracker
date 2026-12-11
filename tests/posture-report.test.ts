// Posture reports between installations: the file format, its checksum, freshness, combining and comparing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonical, sealed, checksum, reportProblem, freshness, combine, change, figure, safeSystem as readSystem, type PostureReport } from "../src/lib/posture-report-core.ts";

const base = (o: Partial<PostureReport> = {}): Omit<PostureReport, "sha256"> => ({
  format: "ramp-posture-report", version: 1, organization: "TEST Org A", unit: null, fisma_only: false, as_of: "2026-11-30T12:00:00.000Z", produced_by: "Test User",
  classification: "", modules: ["fedramp"], systems_count: 3, attention: { red: 2, amber: 1, systems_red: 1 },
  metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Current authorization", value: 2, of: 3, better: "up" }, { key: "expired", label: "Expired", value: 1, better: "down" }] }],
  ...o,
});

test("the checksum ignores key order and catches any change", () => {
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: 3 }] }), canonical({ a: [{ c: 3, d: 2 }], b: 1 }));
  const r = sealed(base());
  assert.equal(reportProblem(JSON.parse(JSON.stringify(r))), null);
  assert.equal(checksum(r), r.sha256);
  const tampered = { ...r, metrics: [{ ...r.metrics[0], metrics: [{ ...r.metrics[0].metrics[0], value: 3 }] }] };
  assert.match(reportProblem(tampered)!, /checksum doesn't match/);
});

test("files that aren't posture reports are refused with a reason", () => {
  assert.match(reportProblem(null)!, /not a posture report/);
  assert.match(reportProblem({ format: "other" })!, /not a RAMP posture report/);
  assert.match(reportProblem(sealed(base({ version: 2 })))!, /version 2/);
  assert.match(reportProblem(sealed(base({ organization: " " })))!, /no organization/);
  assert.match(reportProblem(sealed(base({ as_of: "yesterday" })))!, /valid date/);
  assert.match(reportProblem(sealed(base({ metrics: [{ title: "X", metrics: [{ key: "k", label: "l", value: "1" as unknown as number }] }] })))!, /malformed/);
});

test("freshness: current, old after 45 days, stale after 90", () => {
  assert.deepEqual(freshness("2026-11-30", "2026-12-01"), { days: 1, state: "Current", tone: "ok" });
  assert.equal(freshness("2026-10-01", "2026-12-01").state, "Old");
  assert.equal(freshness("2026-08-01", "2026-12-01").state, "Stale");
});

test("combining adds figures across organizations and counts the reports that have each", () => {
  const a = base(), b = base({ organization: "TEST Org B", metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Current authorization", value: 4, of: 4, better: "up" }] }, { title: "Cryptography", metrics: [{ key: "crypto_uses", label: "Uses", value: 7 }] }] });
  const c = combine([a, b]);
  const auth = c.find((g) => g.title === "Authorization")!.metrics;
  assert.deepEqual(auth.find((m) => m.key === "authorized"), { key: "authorized", label: "Current authorization", value: 6, of: 7, better: "up", reports: 2 });
  assert.equal(auth.find((m) => m.key === "expired")!.reports, 1);
  assert.deepEqual(c.map((g) => g.title), ["Authorization", "Cryptography"]);
  assert.equal(figure(a, "authorized")!.value, 2);
  assert.equal(figure(a, "nope"), null);
});

test("change since the previous report: points for shares, better or worse by direction", () => {
  const m = { key: "authorized", label: "", value: 3, of: 4, better: "up" as const };
  assert.deepEqual(change(m, { ...m, value: 2 }), { text: "+25 pts", tone: "ok" });
  assert.deepEqual(change({ key: "expired", label: "", value: 2, better: "down" }, { key: "expired", label: "", value: 1, better: "down" }), { text: "+1", tone: "bad" });
  assert.deepEqual(change(m, m), { text: "no change", tone: "" });
  assert.equal(change(m, null), null);
});

test("CSV: one row per organization, a column for every figure any reports, blank where one doesn't", async () => {
  const { postureCsvRows } = await import("../src/lib/posture-report-core.ts");
  const a = sealed(base()), b = sealed(base({ organization: "TEST Org B", unit: "East", metrics: [{ title: "Cryptography", metrics: [{ key: "crypto_uses", label: "Uses", value: 7 }] }] }));
  const rows = postureCsvRows([a, b], "2026-12-01");
  assert.deepEqual(rows[0].slice(0, 6), ["Organization", "Unit", "As of", "Days old", "Freshness", "Systems"]);
  assert.ok(rows[0].includes("Authorization: Current authorization") && rows[0].includes("Cryptography: Uses"));
  const col = (r: string[], h: string) => r[rows[0].indexOf(h)];
  assert.equal(col(rows[1], "Authorization: Current authorization"), "2 of 3");
  assert.equal(col(rows[1], "Cryptography: Uses"), "");
  assert.equal(col(rows[2], "Cryptography: Uses"), "7");
  assert.deepEqual([col(rows[2], "Unit"), col(rows[2], "Days old"), col(rows[2], "Freshness")], ["East", "1", "Current"]);
  assert.equal(rows[1].at(-1), a.sha256);
});

test("reporting sources: what can be saved, and the report address they're pulled from", async () => {
  const { sourceProblem, sourceReportUrl } = await import("../src/lib/posture-report-core.ts");
  const ok = { name: "TEST Bn", url: "https://ramp.example.test", token_env: "RMF_INTEG_RAMP_BN", unit: "", fisma: false, systems: false };
  assert.equal(sourceProblem(ok), null);
  assert.match(sourceProblem({ ...ok, url: "http://ramp.example.test" })!, /https/);
  assert.match(sourceProblem({ ...ok, url: "https://u:p@ramp.example.test" })!, /without a user name/);
  assert.match(sourceProblem({ ...ok, url: "nonsense" })!, /address/);
  assert.match(sourceProblem({ ...ok, token_env: "MY_TOKEN" })!, /RMF_INTEG_/);
  assert.match(sourceProblem({ ...ok, unit: "east" })!, /number of an organization unit/);
  assert.match(sourceProblem({ ...ok, name: " " })!, /Name the organization/);
  assert.equal(sourceReportUrl(ok), "https://ramp.example.test/api/v1/posture-report");
  assert.equal(sourceReportUrl({ ...ok, url: "https://ramp.example.test/ramp/", unit: "4", fisma: true, systems: true }), "https://ramp.example.test/ramp/api/v1/posture-report?unit=4&fisma=1&systems=1");
});

test("reports passed on: checked at every level, limited in depth, flattened with the organization each came through", async () => {
  const { flattenIncludes, MAX_DEPTH, postureCsvRows, sourceReportUrl } = await import("../src/lib/posture-report-core.ts");
  const bn = sealed(base({ organization: "TEST Battalion" })), co = sealed(base({ organization: "TEST Company" }));
  const bnWithCo = sealed(base({ organization: "TEST Battalion", includes: [co] }));
  const bde = sealed(base({ organization: "TEST Brigade", includes: [bnWithCo] }));
  assert.equal(reportProblem(JSON.parse(JSON.stringify(bde))), null);
  assert.deepEqual(flattenIncludes(bde).map((x) => [x.report.organization, x.via]), [["TEST Battalion", "TEST Brigade"], ["TEST Company", "TEST Battalion"]]);
  // Changing a passed-on report breaks both its own checksum and the outer one.
  const bad = JSON.parse(JSON.stringify(bde)); bad.includes[0].systems_count = 99;
  assert.match(reportProblem(bad)!, /checksum/);
  const resealedOuter = sealed({ ...bad, sha256: undefined } as never);
  assert.match(reportProblem(resealedOuter)!, /A report it passes on, from TEST Battalion: The checksum/);
  let deep = sealed(base({ organization: "L0" }));
  for (let i = 1; i <= MAX_DEPTH + 1; i++) deep = sealed(base({ organization: `L${i}`, includes: [deep] }));
  assert.match(reportProblem(deep)!, /more than 4 levels/);
  assert.equal(reportProblem(sealed(base({ includes: "x" as never })))!.includes("malformed"), true);
  const rows = postureCsvRows([{ ...bn, came_through: "TEST Brigade" }], "2026-12-01");
  assert.equal(rows[1][rows[0].indexOf("Came through")], "TEST Brigade");
  assert.match(sourceReportUrl({ url: "https://r.example.test", unit: "", fisma: false, systems: false, include: true }), /\?include=1$/);
});

test("expected reporters: due after the newest report, due soon a week before, never reported, and those not listed", async () => {
  const { expectedStatus, expectedProblem, unexpectedReporters } = await import("../src/lib/posture-report-core.ts");
  const { postureReminders } = await import("../src/lib/reminder-core.ts");
  const e = (id: number, organization: string, unit: string | null, every_days = 30) => ({ id, organization, unit, every_days, note: "" });
  const exp = [e(1, "TEST Alpha", null), e(2, "TEST Bravo", "2nd Co"), e(3, "TEST Charlie", null, 90), e(4, "TEST Delta", null)];
  const reports = [
    { id: 10, organization: "TEST Alpha", unit: "HQ", as_of: "2026-10-01T00:00:00Z" },
    { id: 11, organization: "test  alpha", unit: null, as_of: "2026-11-25T00:00:00Z" },
    { id: 12, organization: "TEST Bravo", unit: "1st Co", as_of: "2026-11-29T00:00:00Z" },
    { id: 13, organization: "TEST Bravo", unit: "2nd Co", as_of: "2026-10-01T00:00:00Z" },
    { id: 14, organization: "TEST Charlie", unit: null, as_of: "2026-09-05T00:00:00Z" },
    { id: 15, organization: "TEST Echo", unit: null, as_of: "2026-11-01T00:00:00Z" },
  ];
  const rows = Object.fromEntries(expectedStatus(exp, reports, "2026-12-01").map((r) => [r.expected.id, r]));
  assert.deepEqual([rows[1].state, rows[1].last!.id, rows[1].due], ["On time", 11, "2026-12-25"], "names match ignoring case and spacing; no unit takes any unit's newest");
  assert.deepEqual([rows[2].state, rows[2].last!.id, rows[2].due], ["Overdue", 13, "2026-10-31"], "a unit matches only that unit");
  assert.deepEqual([rows[3].state, rows[3].due], ["Due soon", "2026-12-04"]);
  assert.equal(rows[4].state, "Never reported");
  assert.deepEqual(expectedStatus(exp, reports, "2026-12-01").map((r) => r.state), ["Never reported", "Overdue", "Due soon", "On time"], "worst first");
  assert.deepEqual(unexpectedReporters(exp, reports).map((r) => `${r.organization}|${r.unit}`), ["TEST Bravo|1st Co", "TEST Echo|null"]);
  assert.deepEqual(unexpectedReporters([], reports), [], "nothing is unexpected until a list exists");
  assert.match(expectedProblem({ organization: " ", unit: "", every_days: 30, note: "" })!, /Name the organization/);
  assert.match(expectedProblem({ organization: "X", unit: "", every_days: 0, note: "" })!, /1 to 400/);
  assert.equal(expectedProblem({ organization: "X", unit: "", every_days: 30, note: "" }), null);
  const rem = postureReminders(Object.values(rows).map((r) => ({ organization: r.expected.organization, unit: r.expected.unit, every_days: r.expected.every_days, state: r.state, due: r.due, last: r.last?.as_of.slice(0, 10) ?? null })), [7, 9]);
  assert.equal(rem.length, 3, "on-time organizations aren't reminded");
  assert.ok(rem.every((r) => r.system_id === 0 && r.kind === "Posture" && r.users!.join() === "7,9"));
  assert.match(rem.find((r) => r.title.startsWith("TEST Delta"))!.title, /hasn't sent one yet/);
  assert.deepEqual(postureReminders([{ organization: "X", unit: null, every_days: 30, state: "Overdue", due: "2026-01-01", last: "2025-12-01" }], []), [], "no one to tell");
});

test("targets: floors for figures where higher is better, ceilings where lower is, percentages for shares", async () => {
  const { checkTarget, targetChecks, targetsProblem, targetText, postureCsvRows } = await import("../src/lib/posture-report-core.ts");
  const r = sealed(base({ metrics: [{ title: "Authorization", metrics: [
    { key: "authorized", label: "Current authorization", value: 19, of: 20, better: "up" },
    { key: "expired", label: "Expired", value: 1, of: 20, better: "down" },
    { key: "kev_overdue", label: "KEV past due", value: 0, better: "down" },
    { key: "authorized_hva", label: "HVA authorized", value: 0, of: 0, better: "up" },
    { key: "systems", label: "Systems", value: 20 },
  ] }] }));
  const t = { authorized: 95, expired: 0, kev_overdue: 0, authorized_hva: 100, systems: 10 };
  const { checks, missed } = targetChecks(r, t);
  assert.deepEqual(checks.map((c) => [c.key, c.actual, c.met]), [["authorized", 95, true], ["expired", 5, false], ["kev_overdue", 0, true]], "a share with nothing to count, and a figure with no direction, aren't judged");
  assert.deepEqual(missed.map((c) => c.key), ["expired"]);
  assert.equal(targetText({ of: 1, better: "up" }, 95), "at least 95%");
  assert.equal(targetText({ better: "down" }, 0), "at most 0");
  assert.equal(checkTarget({ key: "x", label: "X", value: 3, better: "up" }, {}), null, "no target");
  assert.match(targetsProblem({ authorized: 120 }, new Set(["authorized"]))!, /at most 100/);
  assert.match(targetsProblem({ kev_overdue: -1 }, new Set())!, /zero or more/);
  assert.match(targetsProblem({ "Bad Key": 1 }, new Set())!, /isn't a figure/);
  assert.equal(targetsProblem({ kev_overdue: 250 }, new Set()), null, "a count may exceed 100");
  const rows = postureCsvRows([r], "2026-12-01", t);
  const col = rows[0].indexOf("Targets missed");
  assert.ok(col > 0);
  assert.equal(rows[1][col], "Expired (5%, target at most 0%)");
  assert.equal(postureCsvRows([r], "2026-12-01")[1][col], "", "no targets, nothing missed");
});

test("targets file: sealed with a checksum, and refused when changed, malformed or of another format", async () => {
  const { sealTargets, targetsFileProblem } = await import("../src/lib/posture-report-core.ts");
  const t = sealTargets({ format: "ramp-posture-targets", version: 1, organization: "TEST HQ", issued_at: "2026-12-01T00:00:00.000Z", issued_by: "Test", targets: { authorized: 95, kev_overdue: 0 } });
  assert.equal(targetsFileProblem(t), null);
  assert.equal(targetsFileProblem(JSON.parse(JSON.stringify(t))), null, "survives a round trip");
  assert.match(targetsFileProblem({ ...t, targets: { authorized: 90, kev_overdue: 0 } })!, /checksum/);
  assert.match(targetsFileProblem({ ...t, format: "ramp-posture-report" })!, /not a RAMP posture targets file/);
  assert.match(targetsFileProblem({ ...t, version: 2 })!, /version 2/);
  assert.match(targetsFileProblem(sealTargets({ ...t, targets: { authorized: -1 } }))!, /zero or more/);
  assert.match(targetsFileProblem(sealTargets({ ...t, targets: { "Bad Key": 1 } }))!, /isn't a figure/);
  assert.match(targetsFileProblem(null)!, /not a RAMP posture targets file/);
});

test("remarks: the statement and remarks on figures are checked, sealed by the checksum, and carried to the CSV", async () => {
  const { remarksProblem, remarkOn, postureCsvRows, REMARK_MAX } = await import("../src/lib/posture-report-core.ts");
  assert.equal(remarksProblem({}), null);
  assert.equal(remarksProblem({ statement: "All figures exclude lab systems.", figures: { authorized: "Two ATOs signed next week." } }), null);
  assert.match(remarksProblem([])!, /malformed/);
  assert.match(remarksProblem({ statement: 3 })!, /statement/);
  assert.match(remarksProblem({ figures: { "Bad Key": "x" } })!, /not a figure key/);
  assert.match(remarksProblem({ figures: { authorized: " " } })!, /remark on authorized/);
  assert.match(remarksProblem({ figures: { authorized: "x".repeat(REMARK_MAX + 1) } })!, /remark on authorized/);
  const r = sealed(base({ remarks: { statement: "Lab systems excluded.", figures: { expired: "Renewal package is with the AO." } } }));
  assert.equal(reportProblem(JSON.parse(JSON.stringify(r))), null);
  assert.equal(remarkOn(r, "expired"), "Renewal package is with the AO.");
  assert.equal(remarkOn(r, "authorized"), null);
  assert.match(reportProblem({ ...r, remarks: { ...r.remarks, statement: "Changed after sealing." } })!, /checksum doesn't match/, "remarks are under the checksum");
  assert.match(reportProblem(sealed(base({ remarks: { figures: { expired: "" } } })))!, /remark on expired/);
  const rows = postureCsvRows([r, sealed(base({ organization: "TEST Org B" }))], "2026-12-01");
  assert.equal(rows[1][rows[0].indexOf("Statement")], "Lab systems excluded.");
  assert.equal(rows[1][rows[0].indexOf("Remarks")], "Authorization: Expired: Renewal package is with the AO.");
  assert.equal(rows[2][rows[0].indexOf("Remarks")], "", "a report without remarks leaves them blank");
});

test("reporting schedule: when this organization's own report is due, and the reminder", async () => {
  const { dutyProblem, dutyStatus } = await import("../src/lib/posture-report-core.ts");
  const { dutyReminder } = await import("../src/lib/reminder-core.ts");
  assert.equal(dutyProblem({ every_days: 30, to: "TEST HQ", note: "" }), null);
  assert.match(dutyProblem({ every_days: 0, to: "", note: "" })!, /1 to 400/);
  assert.match(dutyProblem({ every_days: 1.5, to: "", note: "" })!, /1 to 400/);
  assert.match(dutyProblem({ every_days: 30, to: "x".repeat(121), note: "" })!, /120/);
  assert.match(dutyProblem({ every_days: 30, to: "", note: "x".repeat(501) })!, /500/);
  assert.deepEqual(dutyStatus({ every_days: 30 }, null, "2026-12-01"), { state: "Never sent", due: null, tone: "bad" });
  assert.deepEqual(dutyStatus({ every_days: 30 }, "2026-11-01", "2026-12-01"), { state: "Due soon", due: "2026-12-01", tone: "warn" });
  assert.deepEqual(dutyStatus({ every_days: 30 }, "2026-10-01", "2026-12-01"), { state: "Overdue", due: "2026-10-31", tone: "bad" });
  assert.deepEqual(dutyStatus({ every_days: 30 }, "2026-11-20", "2026-12-01"), { state: "On time", due: "2026-12-20", tone: "ok" });
  assert.equal(dutyStatus({ every_days: 30 }, "2026-11-08", "2026-12-01").state, "Due soon", "7 days left is due soon");
  assert.equal(dutyStatus({ every_days: 30 }, "2026-11-09", "2026-12-01").state, "On time", "8 days left is on time");
  const d = { every_days: 30, to: "TEST HQ" };
  assert.deepEqual(dutyReminder(d, { state: "On time", due: "2026-12-20" }, [1]), []);
  assert.deepEqual(dutyReminder(d, { state: "Overdue", due: "2026-10-31" }, []), [], "no one to tell");
  const [late] = dutyReminder(d, { state: "Overdue", due: "2026-10-31" }, [1, 2]);
  assert.equal(late.title, "The posture report to TEST HQ was due 2026-10-31.");
  assert.equal(late.urgency, "Overdue");
  assert.deepEqual(late.users, [1, 2]);
  assert.equal(late.path, "/metrics#duty");
  assert.match(dutyReminder({ every_days: 90, to: "" }, { state: "Never sent", due: null }, [1])[0].title, /to the organization above is expected every 90 days and none/);
  assert.equal(dutyReminder(d, { state: "Due soon", due: "2026-12-05" }, [1])[0].urgency, "Due soon");
});

test("reported systems: made safe, flagged, ordered most in need first, filtered and exported", async () => {
  const { safeSystem, systemFlags, reportedSystems, filterSystems, systemsCsvRows } = await import("../src/lib/posture-report-core.ts");
  const sys = (o: Record<string, unknown>) => ({ name: "TEST Sys", acronym: null, impact: "Moderate", authorization: "ATO", ato_expires: "2028-01-01", poam_open: 1, poam_late: 0, attention_red: 0, attention_amber: 0, accreditation: [], ...o });
  assert.equal(safeSystem(null), null);
  assert.equal(safeSystem({ name: " " }), null);
  const odd = safeSystem({ name: "TEST Odd", poam_open: "7", ato_expires: "soon", accreditation: "x", frameworks: [null, { framework: "F", state: "Met", score: "110" }] })!;
  assert.deepEqual([odd.poam_open, odd.ato_expires, odd.authorization, odd.accreditation], [0, null, "Unknown", []]);
  assert.deepEqual(odd.frameworks, [{ framework: "F", state: "Met" }], "a score that isn't a number is dropped");
  const today = "2026-12-01";
  assert.deepEqual(systemFlags(safeSystem(sys({}))!, today), []);
  assert.deepEqual(systemFlags(safeSystem(sys({ ato_expires: "2026-11-30" }))!, today).map((f) => [f.kind, f.tone, f.text]), [["authorization", "bad", "Authorization expired 2026-11-30"]]);
  assert.equal(systemFlags(safeSystem(sys({ ato_expires: "2027-03-01" }))!, today)[0].tone, "warn", "within 90 days");
  assert.equal(systemFlags(safeSystem(sys({ ato_expires: "2027-03-02" }))!, today).length, 0, "91 days out");
  assert.equal(systemFlags(safeSystem(sys({ authorization: "Not Authorized", ato_expires: null }))!, today)[0].text, "Not Authorized");
  const many = systemFlags(safeSystem(sys({ attention_red: 1, poam_late: 2, controls: { total: 10, implemented_pct: 50, assessed_pct: 20, overdue: 3 }, frameworks: [{ framework: "CMMC Level 2", state: "Not met" }, { framework: "SP 800-171", state: "Met" }] }))!, today);
  assert.deepEqual(many.map((f) => f.text), ["1 red item", "2 late POA&M items", "CMMC Level 2: Not met", "3 controls overdue for reassessment"]);
  const latest = [
    { id: 1, organization: "TEST Org B", unit: null, as_of: "2026-11-30T00:00:00Z", came_through: null, report: { systems: [sys({ name: "Fine" }), sys({ name: "Expired", ato_expires: "2026-01-01" })] } },
    { id: 2, organization: "TEST Org A", unit: "Ops", as_of: "2026-11-29T00:00:00Z", came_through: "TEST Org B", report: { systems: [sys({ name: "Late", poam_late: 1 }), { name: "" } as never] } },
    { id: 3, organization: "TEST Org C", unit: null, as_of: "2026-11-28T00:00:00Z", came_through: null, report: {} },
  ];
  const { rows, without } = reportedSystems(latest, today);
  assert.deepEqual(rows.map((r) => r.system.name), ["Expired", "Late", "Fine"], "bad flags first, then any flag, then by organization");
  assert.deepEqual(without, ["TEST Org C"]);
  assert.deepEqual(filterSystems(rows, "flagged").map((r) => r.system.name), ["Expired", "Late"]);
  assert.deepEqual(filterSystems(rows, "authorization").map((r) => r.system.name), ["Expired"]);
  assert.deepEqual(filterSystems(rows, "attention").map((r) => r.system.name), ["Late"]);
  assert.deepEqual(filterSystems(rows, "all", "ops").map((r) => r.system.name), ["Late"], "search covers the unit");
  const csv = systemsCsvRows(rows);
  assert.equal(csv[0][0], "Organization");
  assert.equal(csv[1][csv[0].indexOf("Flags")], "Authorization expired 2026-01-01");
  assert.equal(csv[2][csv[0].indexOf("Came through")], "TEST Org B");
});

test("comparing a figure: worst first by its direction, change, target, remark; missing ones last", async () => {
  const { figureRanking, figureChoices, levelOf } = await import("../src/lib/posture-report-core.ts");
  const rep = (org: string, authorized: [number, number] | null, cat1: number | null, remarks?: PostureReport["remarks"]) => ({
    metrics: [{ title: "Authorization", metrics: authorized ? [{ key: "authorized", label: "Current authorization", value: authorized[0], of: authorized[1], better: "up" as const }] : [] },
      { title: "Vulnerabilities", metrics: cat1 === null ? [] : [{ key: "cat1_open", label: "CAT I open", value: cat1, better: "down" as const }] }], remarks, org });
  const o = (id: number, org: string, now: ReturnType<typeof rep>, prev: ReturnType<typeof rep> | null) => ({ latest: { id, organization: org, unit: null, as_of: "2026-11-30T00:00:00Z", report: now }, previous: prev ? { report: prev } : null });
  const orgs = [
    o(1, "TEST A", rep("A", [9, 10], 2), rep("A", [8, 10], 2)),
    o(2, "TEST B", rep("B", [5, 10], 7, { figures: { authorized: "Two ATOs signed next month." } }), null),
    o(3, "TEST C", rep("C", null, 0), null),
    o(4, "TEST D", rep("D", [0, 0], 4), null),
  ];
  const a = figureRanking(orgs, "authorized", { authorized: 80 });
  assert.equal(a.label, "Current authorization");
  assert.equal(a.share, true);
  assert.deepEqual(a.rows.map((r) => r.organization), ["TEST B", "TEST A", "TEST C", "TEST D"], "lowest share first; missing and nothing to count last");
  assert.deepEqual(a.rows.map((r) => r.level), [50, 90, null, null]);
  assert.equal(a.rows[0].remark, "Two ATOs signed next month.");
  assert.equal(a.rows[0].check!.met, false);
  assert.equal(a.rows[1].change!.text, "+10 pts");
  assert.equal(a.rows[2].m, null);
  const c = figureRanking(orgs, "cat1_open");
  assert.deepEqual(c.rows.map((r) => [r.organization, r.level]), [["TEST B", 7], ["TEST D", 4], ["TEST A", 2], ["TEST C", 0]], "highest first where lower is better");
  assert.equal(c.rows[2].change!.text, "no change");
  assert.equal(figureRanking(orgs, "nothing_here").found, false);
  assert.equal(levelOf({ key: "x", label: "x", value: 1, of: 3 }), 33.3);
  const ch = figureChoices(orgs.map((x) => x.latest.report));
  assert.deepEqual(ch.map((g) => [g.title, g.metrics.map((m) => m.key)]), [["Authorization", ["authorized"]], ["Vulnerabilities", ["cat1_open"]]]);
});

test("signatures: each supported key signs and verifies; any change, a wrong key or a wrong fingerprint is caught", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { signReport, signatureProblem, signingKeyInfo, signatureState, keyFingerprint, fingerprintText } = await import("../src/lib/posture-report-core.ts");
  const pem = (k: { privateKey: import("node:crypto").KeyObject }) => k.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const ec = pem(generateKeyPairSync("ec", { namedCurve: "P-384" })), ed = pem(generateKeyPairSync("ed25519")), rsa = pem(generateKeyPairSync("rsa", { modulusLength: 3072 }));
  const r = sealed(base());
  for (const [k, alg] of [[ec, "ES384"], [ed, "Ed25519"], [rsa, "RS384"]] as const) {
    const s = signReport(r, k);
    assert.equal(s.signature!.alg, alg);
    assert.equal(s.sha256, r.sha256, "the checksum doesn't cover the signature");
    assert.equal(reportProblem(JSON.parse(JSON.stringify(s))), null, `${alg} verifies`);
  }
  assert.throws(() => signingKeyInfo(pem(generateKeyPairSync("rsa", { modulusLength: 2048 }))), /3072 bits/);
  assert.throws(() => signingKeyInfo("not a key"), /isn't a private key/);
  const s = signReport(r, ec);
  // Re-sealed after a change, the checksum matches again, but the signature no longer does.
  const changed = { ...sealed({ ...base(), systems_count: 99 }), signature: s.signature };
  assert.match(reportProblem(changed)!, /signature doesn't verify/);
  const other = signReport(r, pem(generateKeyPairSync("ec", { namedCurve: "P-384" })));
  assert.match(signatureProblem({ ...s, signature: { ...s.signature!, value: other.signature!.value } })!, /doesn't verify/);
  assert.match(signatureProblem({ ...s, signature: { ...s.signature!, public_key: other.signature!.public_key } })!, /fingerprint that isn't its key's/);
  assert.match(signatureProblem({ ...s, signature: { ...s.signature!, alg: "Ed25519" } })!, /algorithm/);
  assert.match(signatureProblem({ ...s, signature: { ...s.signature!, public_key: "x" } })!, /no usable public key/);
  assert.match(reportProblem({ ...s, signature: "x" })!, /malformed/);
  const fp = s.signature!.fingerprint;
  assert.equal(fp, keyFingerprint((await import("node:crypto")).createPublicKey(s.signature!.public_key)));
  assert.match(fingerprintText(fp), /^[0-9A-F]{4}( [0-9A-F]{4}){15}$/);
  assert.equal(signatureState(r, new Map()).state, "Unsigned");
  assert.equal(signatureState(s, new Map()).state, "Unregistered key");
  assert.deepEqual(signatureState(s, new Map([[fp, "test org a"]])), { state: "Trusted", tone: "ok", fingerprint: fp, registeredTo: "test org a" }, "organization names match loosely");
  assert.equal(signatureState(s, new Map([[fp, "TEST Org B"]])).state, "Other organization's key");
});

test("signed targets files: verified like reports; a report's signature can't be passed off as a targets file's", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { sealTargets, signTargets, targetsFileProblem, signReport, signatureState, TARGETS_FORMAT } = await import("../src/lib/posture-report-core.ts");
  const key = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const t = sealTargets({ format: TARGETS_FORMAT, version: 1, organization: "TEST HQ", issued_at: "2026-12-01T00:00:00.000Z", issued_by: "TEST", targets: { authorized: 95 } });
  const st = signTargets(t, key);
  assert.equal(st.sha256, t.sha256, "the checksum doesn't cover the signature");
  assert.equal(targetsFileProblem(JSON.parse(JSON.stringify(st))), null);
  assert.equal(targetsFileProblem(t), null, "unsigned files still load");
  const changed = { ...sealTargets({ ...t, targets: { authorized: 50 } } as never), signature: st.signature };
  assert.match(targetsFileProblem(changed)!, /signature doesn't verify: the targets file was changed/);
  // The same key's signature over a report with the same checksum text doesn't verify for a targets file: the kinds are kept apart.
  const asReport = signReport({ ...sealed(base()), sha256: t.sha256 }, key);
  assert.match(targetsFileProblem({ ...t, signature: asReport.signature })!, /doesn't verify/);
  assert.equal(signatureState(st, new Map([[st.signature!.fingerprint, "TEST HQ"]])).state, "Trusted");
});

test("directives in a report: made safe, each organization's standing, and the roll-up across organizations", async () => {
  const { safeDirective, dirOrgState, reportedDirectives, filterDirectives, directivesCsvRows, directiveKey, sourceReportUrl } = await import("../src/lib/posture-report-core.ts");
  assert.equal(safeDirective({ title: "no number" }), null);
  const d = safeDirective({ number: " TASKORD 26-0042 ", title: "Patch it", systems: 3, done: "2", not_met: -1, comply_due: "2026-12-15T00:00", closed: "yes" })!;
  assert.deepEqual([d.number, d.systems, d.done, d.not_met, d.comply_due, d.closed], ["TASKORD 26-0042", 3, 0, 0, "2026-12-15", false]);
  assert.equal(directiveKey("TASKORD  26-0042"), directiveKey("taskord 26-0042"));
  const mk = (o: object) => ({ number: "T-1", kind: "TASKORD", title: "", issuer: "", issued_on: null, comply_due: null, closed: false, systems: 2, done: 0, not_met: 0, open: 2, overdue: 0, not_acknowledged: 0, reported_on: null, ...o });
  assert.equal(dirOrgState(null).state, "Not recorded");
  assert.equal(dirOrgState(mk({ systems: 0, open: 0 })).state, "No systems");
  assert.equal(dirOrgState(mk({ not_met: 1, open: 1 })).state, "Not met");
  assert.equal(dirOrgState(mk({ overdue: 1 })).state, "Overdue");
  assert.equal(dirOrgState(mk({ not_acknowledged: 1 })).state, "Not acknowledged");
  assert.equal(dirOrgState(mk({})).state, "Open");
  assert.equal(dirOrgState(mk({ done: 2, open: 0 })).state, "Done");
  assert.equal(dirOrgState(mk({ closed: true, done: 1, open: 1 })).state, "Closed");
  const rep = (id: number, organization: string, directives?: object[]) => ({ id, organization, unit: null, as_of: "2026-11-30T00:00:00Z", came_through: null, report: { directives: directives as never } });
  const { directives, without } = reportedDirectives([
    rep(1, "TEST A", [mk({ number: "T-1", done: 2, open: 0 }), mk({ number: "T-2", title: "Second", overdue: 1 }), mk({ number: "t-2" }), { junk: true }]),
    rep(2, "TEST B", [mk({ number: "T-1 ", not_met: 1, done: 1, open: 0 })]),
    rep(3, "TEST C"),
  ], [{ number: "T-3", title: "Ours", kind: "CTO", issuer: "HQ", comply_due: "2026-12-01" }]);
  assert.deepEqual(without, ["TEST C"]);
  assert.deepEqual(directives.map((x) => [x.number, x.behind, x.orgs.map((o) => `${o.organization}:${o.st.state}`).join(",")]), [
    ["T-3", 2, "TEST A:Not recorded,TEST B:Not recorded"],
    ["T-1", 1, "TEST B:Not met,TEST A:Done"],
    ["T-2", 1, "TEST A:Overdue"],
  ]);
  const t1 = directives.find((x) => x.number === "T-1")!;
  assert.deepEqual(t1.totals, { systems: 4, done: 3, not_met: 1, open: 0, overdue: 0 });
  assert.ok(directives[0].ours && !t1.ours);
  assert.deepEqual(filterDirectives(directives, "ours").map((x) => x.number), ["T-3"]);
  assert.deepEqual(filterDirectives(directives, "all", "second").map((x) => x.number), ["T-2"]);
  assert.equal(filterDirectives(directives, "behind", "TEST B").length, 2);
  const rows = directivesCsvRows(directives);
  assert.equal(rows.length, 1 + 5);
  assert.equal(rows[0].length, rows[1].length);
  assert.match(sourceReportUrl({ url: "https://r.example.test", unit: "", fisma: false, systems: false, directives: true }), /\?directives=1$/);
});

test("a report whose directives are not a list is refused", () => {
  const r = sealed(base({ directives: "nope" as never }));
  assert.match(reportProblem(r)!, /directives/);
  assert.equal(reportProblem(sealed(base({ directives: [] }))), null);
});

test("a figure's trend over an organization's reports: oldest first, skipping reports without it, better or worse by its direction", async () => {
  const { figureTrend } = await import("../src/lib/posture-report-core.ts");
  const h = (as_of: string, value: number | null, of?: number) => ({ as_of, report: { metrics: value === null ? [] : [{ title: "A", metrics: [{ key: "k", label: "K", value, ...(of !== undefined ? { of } : {}) }] }] } });
  const xs = [h("2026-11-01T00:00:00Z", 3, 4), h("2026-10-01T00:00:00Z", null), h("2026-09-01T00:00:00Z", 1, 4), h("2026-08-01T00:00:00Z", 2, 4)];
  const t1 = figureTrend(xs, "k", "up");
  assert.deepEqual(t1.points, [{ as_of: "2026-08-01", level: 50 }, { as_of: "2026-09-01", level: 25 }, { as_of: "2026-11-01", level: 75 }]);
  assert.deepEqual([t1.word, t1.tone], ["Improving", "ok"]);
  assert.equal(figureTrend(xs, "k", "down").word, "Worsening");
  assert.equal(figureTrend(xs, "k").word, "Rising");
  assert.equal(figureTrend(xs, "k", "up", 2).points.length, 2, "only the latest n reports that have it");
  assert.equal(figureTrend([xs[0]], "k", "up").word, null);
  assert.equal(figureTrend([h("2026-11-01", 2), h("2026-10-01", 2)], "k", "down").word, "Steady");
});

test("what got worse since each organization's previous report, largest change first", async () => {
  const { worseSince } = await import("../src/lib/posture-report-core.ts");
  const rep = (ms: object[]) => ({ metrics: [{ title: "G", metrics: ms as never }] });
  const org = (id: number, organization: string, now: object[], before: object[] | null) => ({ latest: { id, organization, unit: null, as_of: "2026-11-30T00:00:00Z", report: rep(now) }, previous: before ? { as_of: "2026-10-31T00:00:00Z", report: rep(before) } : null });
  const ws = worseSince([
    org(1, "TEST A", [{ key: "a", label: "Authorized", value: 2, of: 4, better: "up" }, { key: "p", label: "Late", value: 9, better: "down" }, { key: "x", label: "Count", value: 9 }],
      [{ key: "a", label: "Authorized", value: 3, of: 4, better: "up" }, { key: "p", label: "Late", value: 3, better: "down" }, { key: "x", label: "Count", value: 1 }]),
    org(2, "TEST B", [{ key: "p", label: "Late", value: 1, better: "down" }], [{ key: "p", label: "Late", value: 3, better: "down" }]),
    org(3, "TEST C", [{ key: "p", label: "Late", value: 1, better: "down" }], null),
    org(4, "TEST D", [{ key: "p", label: "Late", value: 4, better: "down" }, { key: "a", label: "Authorized", value: 4, of: 4, better: "up" }], [{ key: "p", label: "Late", value: 3, better: "down" }, { key: "a", label: "Authorized", value: 3, of: 4, better: "up" }]),
  ]);
  assert.deepEqual(ws.map((w) => [w.organization, w.worse.map((m) => `${m.key} ${m.text}`), w.better]), [["TEST A", ["a -25 pts", "p +6"], 0], ["TEST D", ["p +1"], 1]]);
});

test("headquarters is reminded of directives on which an organization below is behind", async () => {
  const { directivesBehindReminders } = await import("../src/lib/reminder-core.ts");
  assert.deepEqual(directivesBehindReminders([{ number: "T-1", title: "", comply_due: null, behind: [{ who: "A", state: "Overdue" }] }], []), []);
  const r = directivesBehindReminders([
    { number: "T-1", title: "Patch", comply_due: "2026-12-01", behind: [{ who: "A", state: "Overdue" }, { who: "B", state: "Not recorded" }, { who: "C", state: "Not met" }, { who: "D", state: "Not met" }] },
    { number: "T 2", title: "", comply_due: null, behind: [{ who: "A", state: "Not recorded" }] },
    { number: "T-3", title: "", comply_due: null, behind: [] },
  ], [7]);
  assert.deepEqual(r.map((x) => [x.urgency, x.title, x.path, x.users]), [
    ["Overdue", "T-1 (Patch): A overdue; B not recorded; C not met; and 1 more.", "/posture-reports/directives?q=T-1", [7]],
    ["Due soon", "T 2: A not recorded.", "/posture-reports/directives?q=T%202", [7]],
  ]);
});

test("figures compared with the last report sent: worse and better by each figure's direction, largest first", async () => {
  const { compareFigures } = await import("../src/lib/posture-report-core.ts");
  const now = [{ title: "G", metrics: [{ key: "a", label: "A", value: 1, of: 4, better: "up" as const }, { key: "b", label: "B", value: 1, better: "down" as const }, { key: "c", label: "C", value: 5 }, { key: "d", label: "D", value: 9, better: "down" as const }] }];
  const before = { metrics: [{ title: "G", metrics: [{ key: "a", label: "A", value: 2, of: 4 }, { key: "b", label: "B", value: 3 }, { key: "c", label: "C", value: 1 }, { key: "d", label: "D", value: 8 }] }] };
  const c = compareFigures(now, before);
  assert.deepEqual([c.worse.map((m) => `${m.key} ${m.text}`), c.better.map((m) => `${m.key} ${m.text}`)], [["a -25 pts", "d +1"], ["b -2"]]);
});

test("passedOnProblem accepts column names and rows of text, and nothing else", async () => {
  const { passedOnProblem, MAX_DIRECTIVES } = await import("../src/lib/posture-report-core.ts");
  assert.equal(passedOnProblem({ head: ["Number", "Title"], rows: [["T 1", "One"]] }), null);
  assert.equal(passedOnProblem({ head: ["Number"], rows: [] }), null);
  assert.match(passedOnProblem(null)!, /isn't an object/);
  assert.match(passedOnProblem({ head: [], rows: [] })!, /column names/);
  assert.match(passedOnProblem({ head: ["Number"], rows: [[1]] })!, /lists of text/);
  assert.match(passedOnProblem({ head: ["Number"], rows: "x" })!, /lists of text/);
  assert.equal(passedOnProblem({ head: ["Number"], rows: [], closed: [{ number: "T 1", closed_at: null, note: "x" }, { number: "T 2", closed_at: "2026-12-01" }, { number: "T 3" }] }), null);
  assert.match(passedOnProblem({ head: ["Number"], rows: [], closed: "x" })!, /closed directives/);
  assert.match(passedOnProblem({ head: ["Number"], rows: [], closed: [{ closed_at: null }] })!, /no number/);
  assert.match(passedOnProblem({ head: ["Number"], rows: Array.from({ length: MAX_DIRECTIVES + 1 }, () => ["x"]) })!, /more than/);
});

test("passed-on directives: sealed and signed answers verify, and a change after sealing or signing is caught", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { passedOnProblem, sealPassedOn, signPassedOn, signatureState, PASSED_ON_FORMAT } = await import("../src/lib/posture-report-core.ts");
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const f = sealPassedOn({ format: PASSED_ON_FORMAT, version: 1, organization: "TEST HQ", as_of: "2026-12-02T00:00:00.000Z", head: ["Number", "Title"], rows: [["T 1", "One"]], closed: [{ number: "T 0", closed_at: null, note: "" }] });
  assert.equal(passedOnProblem(f), null);
  const g = signPassedOn(f, pem);
  assert.equal(passedOnProblem(g), null);
  assert.equal(signatureState(g, new Map()).state, "Unregistered key");
  assert.match(passedOnProblem({ ...f, rows: [["T 1", "Changed"]] })!, /checksum doesn't match/);
  assert.match(passedOnProblem({ ...g, closed: [] })!, /checksum doesn't match/);
  const other = signPassedOn(sealPassedOn({ ...f, organization: "TEST Other" }), pem);
  assert.match(passedOnProblem({ ...g, signature: other.signature })!, /^the signature doesn't verify/, "a signature lifted from another answer");
  const { sha256: _s, ...unsealed } = g; void _s;
  assert.match(passedOnProblem(unsealed)!, /signed but has no checksum/);
});

test("pullers: one row per account, its latest targets and directives reads, late after two days", async () => {
  const { pullers, PULL_LATE_HOURS } = await import("../src/lib/posture-report-core.ts");
  const now = new Date("2026-12-10T12:00:00Z");
  const rows = [
    { user_id: 5, username: "dwing", name: "Wing token", active: 1, action: "API: read posture targets", last: "2026-12-10 06:00:00", n: 9 },
    { user_id: 5, username: "dwing", name: "Wing token", active: 1, action: "API: read passed-on directives", last: "2026-12-10 06:00:01", n: 7 },
    { user_id: 6, username: "old", name: null, active: 0, action: "API: read posture targets", last: "2026-12-07 06:00:00", n: 3 },
    { user_id: 7, username: "x", name: "X", active: 1, action: "Something else", last: "2026-12-10 06:00:00", n: 1 },
  ];
  const ps = pullers(rows, now);
  assert.equal(PULL_LATE_HOURS, 48);
  assert.equal(ps.length, 2, "other actions ignored");
  assert.deepEqual([ps[0].name, ps[0].targets, ps[0].directives, ps[0].reads, ps[0].late], ["Wing token", "2026-12-10 06:00:00", "2026-12-10 06:00:01", 16, false]);
  assert.deepEqual([ps[1].name, ps[1].active, ps[1].directives, ps[1].late], ["old", false, null, true]);
});

test("stoppedPullReminders: one overdue item for active late accounts, to administrators", async () => {
  const { stoppedPullReminders } = await import("../src/lib/reminder-core.ts");
  const p = (name: string, late: boolean, active = true) => ({ name, last: "2026-12-01 06:00:00", late, active });
  assert.deepEqual(stoppedPullReminders([p("Wing", false)], [1]), []);
  assert.deepEqual(stoppedPullReminders([p("Wing", true, false)], [1]), [], "a disabled account no longer pulls on purpose");
  assert.deepEqual(stoppedPullReminders([p("Wing", true)], []), []);
  const [r] = stoppedPullReminders([p("Wing", true), p("Group", true), p("Ok", false)], [1, 2]);
  assert.deepEqual([r.urgency, r.path, r.users, r.kind], ["Overdue", "/posture-reports#pulls", [1, 2], "Posture"]);
  assert.match(r.title, /^2 organizations below have stopped pulling .*: Wing \(last 2026-12-01\); Group \(last 2026-12-01\)\./);
});

test("posture report systems carry the baseline name, optional for older reports", async () => {
  const { safeSystem, systemsCsvRows } = await import("../src/lib/posture-report-core.ts");
  assert.equal(safeSystem({ name: "Alpha", baseline: "CMS ARS 5.2 Moderate" })!.baseline, "CMS ARS 5.2 Moderate");
  assert.equal("baseline" in safeSystem({ name: "Old" })!, false, "a report from before has none");
  assert.equal(safeSystem({ name: "Long", baseline: "x".repeat(500) })!.baseline!.length, 200);
  const sys = safeSystem({ name: "Alpha", baseline: "DHS 4300A High (Attachment CC)" })!;
  const [head, line] = systemsCsvRows([{ report_id: 1, organization: "Org", unit: null, as_of: "2026-12-05T00:00:00Z", came_through: null, system: sys, flags: [] } as never]);
  assert.equal(line[head.indexOf("Baseline")], "DHS 4300A High (Attachment CC)");
  assert.equal(head.length, line.length);
});

test("a received system's impossible ATO expiry is left blank", () => {
  assert.equal(readSystem({ name: "A", ato_expires: "2027-02-30" })!.ato_expires, null);
  assert.equal(readSystem({ name: "A", ato_expires: "2027-02-28T00:00:00Z" })!.ato_expires, "2027-02-28");
});
