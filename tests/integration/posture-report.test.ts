// Posture reports end to end: produced from one organization's records, imported at headquarters, grouped and compared.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user, system, role, unit } from "./fixtures.ts";

test("a posture report is produced from the records, imported once by an administrator, and grouped by organization", async () => {
  const { buildPostureReport, importPostureReport, latestPostureReports, postureHistory, deletePostureReport, sealed } = await import("../../src/lib/posture-report.ts");
  setSetting("org_name", "TEST Subordinate");
  const isso = user(), admin = user({ admin: true }), plain = user();
  const a = system("TEST posture A"), b = system("TEST posture B");
  role(isso, a, "ISSO"); role(isso, b, "ISSO");
  run("UPDATE systems SET ato_status = 'ATO', ato_expiration = '2020-01-01' WHERE id = ?", a);
  const r1 = buildPostureReport(isso, { unit: null, fismaOnly: false, systems: true }, new Date("2026-10-01T00:00:00Z"));
  assert.equal(r1.organization, "TEST Subordinate");
  assert.equal(r1.systems_count, 2);
  assert.ok(r1.attention.red >= 1, "the expired ATO is a red item");
  assert.deepEqual(r1.systems!.map((s) => s.name).sort(), ["TEST posture A", "TEST posture B"]);
  assert.ok(r1.metrics.some((g) => g.metrics.some((m) => m.key === "authorized")));
  assert.equal(buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false }).systems, undefined, "systems only when chosen");
  assert.throws(() => importPostureReport(plain, JSON.stringify(r1), "r1.json"), /administrators/);
  const imp = importPostureReport(admin, JSON.stringify(r1), "r1.json");
  assert.equal(imp.organization, "TEST Subordinate");
  assert.throws(() => importPostureReport(admin, JSON.stringify(r1), "again.json"), /already imported/);
  assert.throws(() => importPostureReport(admin, JSON.stringify({ ...r1, systems_count: 99 }), "bad.json"), /checksum/);
  assert.throws(() => importPostureReport(admin, "not json", "x.json"), /not valid JSON/);
  const r2 = buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false }, new Date("2026-11-30T00:00:00Z"));
  importPostureReport(admin, "﻿" + JSON.stringify(r2), "r2.json");
  const other = sealed({ ...r2, organization: "TEST Sibling", sha256: undefined } as never);
  importPostureReport(admin, JSON.stringify(other), "sib.json");
  const orgs = latestPostureReports().filter((o) => o.latest.organization.startsWith("TEST "));
  const sub = orgs.find((o) => o.latest.organization === "TEST Subordinate")!;
  assert.equal(sub.latest.as_of.slice(0, 10), "2026-11-30");
  assert.equal(sub.previous!.as_of.slice(0, 10), "2026-10-01");
  assert.equal(sub.count, 2);
  assert.ok(orgs.some((o) => o.latest.organization === "TEST Sibling"));
  assert.equal(postureHistory(sub.latest).length, 2);
  deletePostureReport(admin, sub.latest.id);
  assert.equal(postureHistory(sub.previous!).length, 1);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action LIKE 'Removed posture report from TEST Subordinate%'"));
});

test("read API: the posture report over the token owner's systems", async () => {
  const route = await import("../../src/app/api/v1/posture-report/route.ts");
  const { createToken } = await import("../../src/lib/api.ts");
  const { reportProblem } = await import("../../src/lib/posture-report-core.ts");
  setSetting("api_enabled", "1");
  const u = user(), s = system("TEST posture API"); role(u, s, "ISSM");
  const tok = createToken(u, "TEST posture", "read", 7);
  const res = await route.GET(new Request("https://ramp.example.test/api/v1/posture-report?systems=1", { headers: { authorization: `Bearer ${tok}` } }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(reportProblem(body), null, "the API's report imports like the file");
  assert.deepEqual(body.systems.map((x: { name: string }) => x.name), ["TEST posture API"]);
  assert.equal((await route.GET(new Request("https://ramp.example.test/api/v1/posture-report"))).status, 401);
});

test("reporting sources: pulled reports are checked and kept like files; failures are recorded; daily pulls follow the schedule", async () => {
  const { savePostureSource, pullPostureSource, postureSources, scheduledPosturePulls, deletePostureSource } = await import("../../src/lib/posture-pull.ts");
  const { sealed, latestPostureReports } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), plain = user();
  const input = { name: "TEST Pulled Org", url: "https://ramp.pull.example.test", token_env: "RMF_INTEG_TEST_PULL", unit: "", fisma: false, systems: true };
  assert.throws(() => savePostureSource(plain, input), /administrators/);
  assert.throws(() => savePostureSource(admin, { ...input, token_env: "TOKEN" }), /RMF_INTEG_/);
  savePostureSource(admin, input);
  const src = postureSources().find((x) => x.name === "TEST Pulled Org")!;
  setSetting("network_mode", "airgapped");
  await assert.rejects(pullPostureSource(admin, src.id), /Air-gapped/);
  setSetting("network_mode", "connected"); setSetting("allowed_hosts", "ramp.pull.example.test");
  delete process.env.RMF_INTEG_TEST_PULL;
  await assert.rejects(pullPostureSource(admin, src.id), /isn't set/);
  process.env.RMF_INTEG_TEST_PULL = "test-token-value";
  const report = sealed({ format: "ramp-posture-report", version: 1, organization: "TEST Pulled Org", unit: null, fisma_only: false, as_of: "2026-11-30T00:00:00.000Z", produced_by: "TEST", classification: "", modules: [], systems_count: 1, attention: { red: 0, amber: 0, systems_red: 0 }, metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Authorized", value: 1, of: 1 }] }] });
  const seen: { url: string; auth: string | null }[] = [];
  const realFetch = globalThis.fetch;
  let body = JSON.stringify(report);
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => { seen.push({ url: String(u), auth: new Headers(init?.headers).get("authorization") }); return new Response(body, { status: 200 }); }) as typeof fetch;
  try {
    assert.match(await pullPostureSource(admin, src.id), /received the report of 2026-11-30 from TEST Pulled Org/);
    assert.deepEqual(seen[0], { url: "https://ramp.pull.example.test/api/v1/posture-report?systems=1", auth: "Bearer test-token-value" });
    assert.ok(latestPostureReports().some((o) => o.latest.organization === "TEST Pulled Org"));
    assert.match(await pullPostureSource(admin, src.id), /unchanged/);
    body = JSON.stringify({ ...report, systems_count: 5 });
    await assert.rejects(pullPostureSource(admin, src.id), /checksum/);
    assert.match(postureSources().find((x) => x.id === src.id)!.last_result, /failed: The checksum/);
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Posture report pull from TEST Pulled Org failed'"));
    // Daily: a source tried within the hour waits; one last good over a day ago and not tried recently is pulled.
    body = JSON.stringify(report); seen.length = 0;
    assert.deepEqual(await scheduledPosturePulls(new Date()), [], "tried moments ago");
    run("UPDATE posture_sources SET last_try = ?, last_ok = ? WHERE id = ?", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", src.id);
    const r = await scheduledPosturePulls(new Date());
    assert.equal(seen.length, 1);
    assert.match(r[0], /unchanged/);
  } finally { globalThis.fetch = realFetch; delete process.env.RMF_INTEG_TEST_PULL; setSetting("network_mode", "airgapped"); }
  deletePostureSource(admin, src.id);
  assert.equal(postureSources().some((x) => x.id === src.id), false);
});

test("posture viewers: administrators name who else sees reported posture; only administrators change it", async () => {
  const { canViewPosture, setPostureViewer, postureViewers } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), ciso = user(), other = user(), gone = user();
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  assert.ok(canViewPosture(admin));
  assert.equal(canViewPosture(ciso), false);
  assert.throws(() => setPostureViewer(ciso, ciso.id, true), /administrators/);
  assert.throws(() => setPostureViewer(admin, gone.id, true), /disabled/);
  setPostureViewer(admin, ciso.id, true);
  assert.ok(canViewPosture(ciso));
  assert.equal(canViewPosture(other), false);
  assert.ok(postureViewers().some((v) => v.id === ciso.id));
  assert.equal(canViewPosture({ ...ciso, active: 0 }), false, "a disabled viewer loses access");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action LIKE 'Named % as a posture viewer'"));
  setPostureViewer(admin, ciso.id, false);
  assert.equal(canViewPosture(ciso), false);
});

test("a three-level chain: passed-on reports are kept as their own, marked, and only direct reports are passed on again", async () => {
  const { storePostureReport, latestPostureReports, buildPostureReport, postureHistory, sealed } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true });
  const mk = (org: string, extra: Record<string, unknown> = {}) => sealed({ format: "ramp-posture-report", version: 1, organization: org, unit: null, fisma_only: false, as_of: "2026-11-29T00:00:00.000Z", produced_by: "TEST", classification: "", modules: [], systems_count: 2, attention: { red: 1, amber: 0, systems_red: 1 }, metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Authorized", value: 1, of: 2 }] }], ...extra } as never);
  const company = mk("TEST Chain Company"), battalion = mk("TEST Chain Battalion", { includes: [company] }), brigade = mk("TEST Chain Brigade", { includes: [battalion] });
  const r = storePostureReport(admin, JSON.stringify(brigade), "brigade.json", "file");
  assert.equal(r.status, "imported");
  const all = latestPostureReports().filter((o) => o.latest.organization.startsWith("TEST Chain"));
  assert.deepEqual(all.map((o) => [o.latest.organization, o.latest.came_through]).sort(), [["TEST Chain Battalion", "TEST Chain Brigade"], ["TEST Chain Brigade", null], ["TEST Chain Company", "TEST Chain Battalion"]]);
  assert.deepEqual(latestPostureReports(true).filter((o) => o.latest.organization.startsWith("TEST Chain")).map((o) => o.latest.organization), ["TEST Chain Brigade"], "only direct reports");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Imported posture report from TEST Chain Brigade' AND details LIKE '%\"passed_on\":2%'"));
  // Passing on again: only the direct report goes, carrying its own nested ones, so nothing is duplicated.
  const division = buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false, includeReceived: true });
  const names = (division.includes ?? []).map((x) => x.organization);
  assert.ok(names.includes("TEST Chain Brigade") && !names.includes("TEST Chain Battalion") && !names.includes("TEST Chain Company"));
  assert.equal(division.includes!.find((x) => x.organization === "TEST Chain Brigade")!.includes![0].organization, "TEST Chain Battalion");
  assert.equal(postureHistory({ organization: "TEST Chain Company", unit: null }).length, 1);
});

test("expected reporters: administrators keep the list; late and missing reports reach administrators and posture viewers", async () => {
  const { saveExpectedReporter, deleteExpectedReporter, expectedPicture, expectedReporters, setPostureViewer } = await import("../../src/lib/posture-report.ts");
  const { gatherReminders, buildDigests, reminderRoster } = await import("../../src/lib/reminders.ts");
  const admin = user({ admin: true }), viewer = user(), other = user();
  assert.throws(() => saveExpectedReporter(viewer, { organization: "TEST Expected Never", unit: "", every_days: 30, note: "" }), /administrators/);
  saveExpectedReporter(admin, { organization: "TEST Expected Never", unit: "", every_days: 30, note: "monthly" });
  assert.throws(() => saveExpectedReporter(admin, { organization: "test expected never", unit: "", every_days: 60, note: "" }), /already expected/);
  assert.throws(() => saveExpectedReporter(admin, { organization: "TEST Expected Bad", unit: "", every_days: 0, note: "" }), /1 to 400/);
  const row = expectedPicture("2026-12-01").rows.find((r) => r.expected.organization === "TEST Expected Never")!;
  assert.equal(row.state, "Never reported");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Added TEST Expected Never as expected to report posture every 30 days'"));
  setPostureViewer(admin, viewer.id, true);
  run("UPDATE users SET email = ?, email_reminders = 1 WHERE id IN (?, ?, ?)", "test@example.test", admin.id, viewer.id, other.id);
  const items = gatherReminders().filter((r) => r.kind === "Posture" && r.title.startsWith("TEST Expected Never"));
  assert.equal(items.length, 1);
  const digests = buildDigests(items, reminderRoster());
  assert.ok(digests.some((d) => d.user_id === admin.id) && digests.some((d) => d.user_id === viewer.id));
  assert.ok(!digests.some((d) => d.user_id === other.id), "only administrators and posture viewers");
  const id = expectedReporters().find((e) => e.organization === "TEST Expected Never")!.id;
  deleteExpectedReporter(admin, id);
  assert.ok(!expectedReporters().some((e) => e.id === id));
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'No longer expecting posture reports from TEST Expected Never'"));
  setPostureViewer(admin, viewer.id, false);
});

test("targets: administrators set them, changes are audited, and the figures offered come from the latest reports", async () => {
  const { setPostureTargets, postureTargets, targetableFigures, storePostureReport, sealed } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), viewer = user();
  storePostureReport(admin, JSON.stringify(sealed({ format: "ramp-posture-report", version: 1, organization: "TEST Targets Org", unit: null, fisma_only: false, as_of: "2026-11-29T00:00:00.000Z", produced_by: "TEST", classification: "", modules: [], systems_count: 2, attention: { red: 0, amber: 0, systems_red: 0 }, metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Authorized", value: 1, of: 2, better: "up" }, { key: "plain", label: "No direction", value: 3 }] }] } as never)), "t.json", "file");
  const figs = targetableFigures();
  assert.ok(figs.some((f) => f.key === "authorized" && f.group === "Authorization"));
  assert.ok(!figs.some((f) => f.key === "plain"), "figures with no direction take no target");
  assert.throws(() => setPostureTargets(viewer, { authorized: 90 }, new Set(["authorized"])), /administrators/);
  assert.throws(() => setPostureTargets(admin, { authorized: 190 }, new Set(["authorized"])), /at most 100/);
  assert.equal(setPostureTargets(admin, { authorized: 90 }, new Set(["authorized"])), 1);
  assert.deepEqual(postureTargets(), { authorized: 90 });
  assert.equal(setPostureTargets(admin, { authorized: 90 }, new Set(["authorized"])), 0, "nothing changed, nothing audited");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Changed posture targets (1)' AND details LIKE '%\"to\":90%'"));
  setPostureTargets(admin, {}, new Set());
  assert.deepEqual(postureTargets(), {});
});

test("targets passed down: the file from above is checked, kept, judged against and replaced only by newer targets", async () => {
  const { setPostureTargets, buildTargetsFile, importUpstreamTargets, upstreamTargets, clearUpstreamTargets, checkTarget, sealTargets, storeUpstreamTargets } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), plain = user();
  setSetting("org_name", "TEST Headquarters");
  assert.throws(() => buildTargetsFile(plain), /administrators and posture viewers/);
  setPostureTargets(admin, {}, new Set());
  assert.throws(() => buildTargetsFile(admin), /No targets/);
  setPostureTargets(admin, { authorized: 95 }, new Set(["authorized"]));
  const file = buildTargetsFile(admin, new Date("2026-12-01T00:00:00Z"));
  assert.equal(file.organization, "TEST Headquarters");
  assert.deepEqual(file.targets, { authorized: 95 });
  // At the organization below:
  assert.throws(() => importUpstreamTargets(plain, JSON.stringify(file)), /administrators/);
  assert.throws(() => importUpstreamTargets(admin, JSON.stringify({ ...file, targets: { authorized: 50 } })), /checksum/);
  importUpstreamTargets(admin, "﻿" + JSON.stringify(file));
  const up = upstreamTargets()!;
  assert.equal(up.organization, "TEST Headquarters");
  assert.equal(checkTarget({ key: "authorized", label: "Authorized", value: 9, of: 10, better: "up" }, up.targets)!.met, false, "90% misses 95%");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Imported posture targets from TEST Headquarters'"));
  const older = sealTargets({ ...file, issued_at: "2026-11-01T00:00:00.000Z", targets: { authorized: 80 }, sha256: undefined } as never);
  assert.equal(storeUpstreamTargets(admin, JSON.stringify(sealTargets({ ...file, issued_at: "2026-11-01T00:00:00.000Z", sha256: undefined } as never)), "file").status, "unchanged", "the same targets with another date are unchanged, not refused");
  assert.throws(() => importUpstreamTargets(admin, JSON.stringify(older)), /older than the ones in use/);
  const newer = sealTargets({ ...file, issued_at: "2026-12-15T00:00:00.000Z", targets: { authorized: 90 }, sha256: undefined } as never);
  importUpstreamTargets(admin, JSON.stringify(newer));
  assert.deepEqual(upstreamTargets()!.targets, { authorized: 90 });
  clearUpstreamTargets(admin);
  assert.equal(upstreamTargets(), null);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Removed posture targets from TEST Headquarters'"));
  setPostureTargets(admin, {}, new Set());
});

test("targets pulled from above: checked like a file, unchanged noted, failures recorded, daily on the schedule", async () => {
  const { saveUpstreamSource, clearUpstreamSource, pullUpstreamTargets, upstreamSource, scheduledPosturePulls } = await import("../../src/lib/posture-pull.ts");
  const { upstreamTargets, clearUpstreamTargets, sealTargets } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), plain = user();
  assert.throws(() => saveUpstreamSource(plain, { url: "https://ramp.hq.example.test", token_env: "RMF_INTEG_TEST_HQ" }), /administrators/);
  assert.throws(() => saveUpstreamSource(admin, { url: "http://ramp.hq.example.test", token_env: "RMF_INTEG_TEST_HQ" }), /https/);
  saveUpstreamSource(admin, { url: "https://ramp.hq.example.test/", token_env: "RMF_INTEG_TEST_HQ" });
  assert.equal(upstreamSource()!.url, "https://ramp.hq.example.test");
  clearUpstreamTargets(admin);
  setSetting("network_mode", "airgapped");
  await assert.rejects(pullUpstreamTargets(admin), /Air-gapped/);
  setSetting("network_mode", "connected"); setSetting("allowed_hosts", "ramp.hq.example.test");
  process.env.RMF_INTEG_TEST_HQ = "test-token-value";
  const file = sealTargets({ format: "ramp-posture-targets", version: 1, organization: "TEST Pull HQ", issued_at: "2026-12-01T00:00:00.000Z", issued_by: "Test", targets: { authorized: 95 } });
  const seen: { url: string; auth: string | null }[] = [];
  const realFetch = globalThis.fetch;
  let body = JSON.stringify(file), status = 200;
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => { seen.push({ url: String(u), auth: new Headers(init?.headers).get("authorization") }); return new Response(body, { status }); }) as typeof fetch;
  try {
    assert.match(await pullUpstreamTargets(admin), /received 1 target\(s\) of 2026-12-01 from TEST Pull HQ/);
    assert.deepEqual(seen[0], { url: "https://ramp.hq.example.test/api/v1/posture-targets", auth: "Bearer test-token-value" });
    assert.deepEqual(upstreamTargets()!.targets, { authorized: 95 });
    assert.match(await pullUpstreamTargets(admin), /unchanged/);
    body = JSON.stringify({ ...file, targets: { authorized: 10 } });
    await assert.rejects(pullUpstreamTargets(admin), /checksum/);
    assert.match(upstreamSource()!.last_result, /failed: The checksum/);
    assert.deepEqual(upstreamTargets()!.targets, { authorized: 95 }, "a bad pull leaves the targets in use");
    status = 403; body = JSON.stringify({ error: "nope" });
    await assert.rejects(pullUpstreamTargets(admin), /HTTP 403/);
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Posture targets pull failed'"));
    // Daily: tried moments ago waits; one last good over a day ago and not tried recently is pulled.
    status = 200; body = JSON.stringify(file); seen.length = 0;
    const before = await scheduledPosturePulls(new Date());
    assert.ok(!before.some((x) => /targets/.test(x)), "tried moments ago");
    setSetting("upstream_targets_source", JSON.stringify({ ...upstreamSource()!, last_try: "2026-01-01T00:00:00.000Z", last_ok: "2026-01-01T00:00:00.000Z" }));
    const r = await scheduledPosturePulls(new Date());
    assert.ok(r.some((x) => /targets of 2026-12-01 unchanged/.test(x)));
  } finally { globalThis.fetch = realFetch; delete process.env.RMF_INTEG_TEST_HQ; setSetting("network_mode", "airgapped"); }
  clearUpstreamSource(admin);
  assert.equal(upstreamSource(), null);
  clearUpstreamTargets(admin);
});

test("remarks: administrators write them, they go in the report for the figures it carries, and arrive with it", async () => {
  const { setPostureStatement, setPostureRemark, postureRemarks, buildPostureReport, storePostureReport, postureReport, remarkOn } = await import("../../src/lib/posture-report.ts");
  setSetting("org_name", "TEST Remarks Org");
  const admin = user({ admin: true }), plain = user();
  system("TEST remarks system");
  assert.throws(() => setPostureStatement(plain, "x"), /administrators/);
  assert.throws(() => setPostureRemark(plain, "authorized", "x"), /administrators/);
  assert.throws(() => setPostureRemark(admin, "Not A Key", "x"), /Choose a figure/);
  assert.throws(() => setPostureRemark(admin, "authorized", "x".repeat(1001)), /at most 1000/);
  assert.equal(setPostureStatement(admin, "  Figures exclude the lab enclave.  "), true);
  assert.equal(setPostureStatement(admin, "Figures exclude the lab enclave."), false, "no change, nothing audited");
  assert.equal(setPostureRemark(admin, "authorized", "Two ATO decisions are due 2027-01-10."), true);
  assert.equal(setPostureRemark(admin, "no_such_figure", "Kept, but not sent."), true);
  assert.deepEqual(Object.keys(postureRemarks().figures).sort(), ["authorized", "no_such_figure"]);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Set the posture remark on authorized' AND details LIKE '%2027-01-10%'"));
  const r = buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }, new Date("2026-12-01T00:00:00Z"));
  assert.equal(r.remarks?.statement, "Figures exclude the lab enclave.");
  assert.deepEqual(Object.keys(r.remarks?.figures ?? {}), ["authorized"], "only remarks on figures the report carries are sent");
  const kept = storePostureReport(admin, JSON.stringify(r), "remarks.json", "file");
  assert.equal(remarkOn(postureReport(kept.id)!.report, "authorized"), "Two ATO decisions are due 2027-01-10.");
  setPostureRemark(admin, "authorized", ""); setPostureRemark(admin, "no_such_figure", ""); setPostureStatement(admin, "");
  assert.deepEqual(postureRemarks(), { statement: "", figures: {} });
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Removed the posture report statement'"));
  assert.equal(buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }).remarks, undefined, "no remarks, no field");
});

test("reporting schedule: administrators set it; a download or a pull counts as sent; administrators are reminded", async () => {
  const { setReportingDuty, reportingDuty, dutyPicture, lastPostureSent } = await import("../../src/lib/posture-report.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { audit } = await import("../../src/lib/auth.ts");
  const admin = user({ admin: true }), plain = user();
  assert.throws(() => setReportingDuty(plain, { every_days: 30, to: "TEST HQ", note: "" }), /administrators/);
  assert.throws(() => setReportingDuty(admin, { every_days: 0, to: "TEST HQ", note: "" }), /1 to 400/);
  setReportingDuty(admin, { every_days: 30, to: " TEST HQ ", note: "by the 5th" });
  assert.deepEqual(reportingDuty(), { every_days: 30, to: "TEST HQ", note: "by the 5th" });
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Set the posture reporting schedule' AND details LIKE '%TEST HQ%'"));
  audit(plain, "API: read posture report", { details: { via: "token" } });
  const last = lastPostureSent()!;
  assert.equal(last.how, "pulled through the API");
  assert.equal(last.by, plain.username);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(dutyPicture(today)!.state, "On time", "a report just pulled");
  assert.ok(!gatherReminders(today).some((r) => r.kind === "Posture" && r.title.includes("TEST HQ")));
  // A year on, it is overdue, and the reminder goes to administrators only.
  const later = new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);
  assert.equal(dutyPicture(later)!.state, "Overdue");
  const rem = gatherReminders(later).find((r) => r.kind === "Posture" && r.title.startsWith("The posture report to TEST HQ was due"))!;
  assert.ok(rem.users?.includes(admin.id) && !rem.users?.includes(plain.id));
  audit(admin, "Exported posture report", {});
  assert.equal(lastPostureSent()!.how, "downloaded");
  setReportingDuty(admin, null);
  assert.equal(reportingDuty(), null);
  assert.equal(dutyPicture(), null);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Stopped tracking the posture reporting schedule'"));
});

test("the per-system summary carries each system's controls and its required frameworks with their scores", async () => {
  const { buildPostureReport } = await import("../../src/lib/posture-report.ts");
  const { reqs, setRequired } = await import("../../src/lib/frameworks.ts");
  const admin = user({ admin: true }), u = unit("TEST Posture Systems Unit");
  const a = system("TEST posture controls", u), b = system("TEST posture bare", u);
  for (const c of ["tp-1", "tp-2", "tp-3", "tp-4"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', 'tp', ?, 'TEST control', ?)", c, c.toUpperCase(), c);
  run("INSERT INTO system_controls(system_id, control_id, impl_status, assess_status) VALUES (?, 'tp-1', 'Implemented', 'Satisfied'), (?, 'tp-2', 'Implemented', 'Not Assessed'), (?, 'tp-3', 'Planned', 'Not Assessed'), (?, 'tp-4', 'Planned', 'Not Assessed')", a, a, a, a);
  setRequired(admin, a, "nist-171r2", "TEST DFARS 7012");
  const rq = reqs("r2");
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, status, assessed_on, created_by) VALUES (?, 'nist-171r2', 'TEST', 'Completed', '2026-11-20', ?)", a, admin.id).lastInsertRowid);
  const five = rq.find((r) => r.points === 5 && !r.ssp)!;
  for (const r of rq) run("INSERT INTO fw_results(assessment_id, req_id, result) VALUES (?,?,?)", aid, r.id, r.id === five.id ? "NOT MET" : "MET");
  const r = buildPostureReport(admin, { unit: u, fismaOnly: false, systems: true });
  const sa = r.systems!.find((x) => x.name === "TEST posture controls")!, sb = r.systems!.find((x) => x.name === "TEST posture bare")!;
  assert.deepEqual(sa.controls, { total: 4, implemented_pct: 50, assessed_pct: 25, overdue: 0 });
  assert.equal(sa.frameworks!.length, 1);
  assert.equal(sa.frameworks![0].framework, "NIST SP 800-171 Rev 2");
  assert.deepEqual([sa.frameworks![0].score, sa.frameworks![0].max], [105, 110]);
  assert.equal(sb.controls, undefined, "no controls, no figures");
  assert.equal(sb.frameworks, undefined);
  assert.equal(buildPostureReport(admin, { unit: u, fismaOnly: false, systems: false }).systems, undefined);
});

test("signed reports: the key file signs; the organization above trusts the key and can refuse anything else", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const fsm = await import("node:fs"), os = await import("node:os"), pathm = await import("node:path");
  const { buildPostureReport, storePostureReport, signingStatus, trustReportKey, trustKey, untrustKey, trustedKeys, setRequireSigned, postureReport, signatureState, trustedKeyMap, sealed } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), plain = user();
  setSetting("org_name", "TEST Signing Org");
  const dir = fsm.mkdtempSync(pathm.join(os.tmpdir(), "ramp-sign-")), keyFile = pathm.join(dir, "posture.key");
  fsm.writeFileSync(keyFile, generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" }));
  const was = process.env.RMF_POSTURE_SIGNING_KEY;
  try {
    delete process.env.RMF_POSTURE_SIGNING_KEY;
    assert.deepEqual(signingStatus(), { state: "off" });
    assert.equal(buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }).signature, undefined);
    process.env.RMF_POSTURE_SIGNING_KEY = pathm.join(dir, "missing.key");
    assert.equal(signingStatus().state, "error");
    assert.throws(() => buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }), /can't be read/, "never silently unsigned");
    process.env.RMF_POSTURE_SIGNING_KEY = keyFile;
    const st = signingStatus();
    assert.equal(st.state, "on");
    const r = buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }, new Date("2026-12-01T00:00:00Z"));
    assert.equal(r.signature!.alg, "ES384");
    assert.equal(r.signature!.fingerprint, (st as { fingerprint: string }).fingerprint);
    const kept = storePostureReport(admin, JSON.stringify(r), "signed.json", "file");
    assert.equal(signatureState(postureReport(kept.id)!.report, trustedKeyMap()).state, "Unregistered key");
    assert.throws(() => trustReportKey(plain, kept.id), /administrators/);
    trustReportKey(admin, kept.id);
    assert.equal(signatureState(postureReport(kept.id)!.report, trustedKeyMap()).state, "Trusted");
    assert.ok(trustedKeys().some((k) => k.organization === "TEST Signing Org"));
    assert.throws(() => trustKey(admin, { organization: "TEST Other", public_key: r.signature!.public_key, note: "" }), /already trusted for TEST Signing Org/);
    assert.throws(() => trustKey(admin, { organization: "TEST Other", public_key: "junk", note: "" }), /isn't a public key/);
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Trusted a posture report signing key for TEST Signing Org'"));
    // Required: an unsigned report, or one signed by a key not trusted for that organization, is refused.
    setRequireSigned(admin, true);
    delete process.env.RMF_POSTURE_SIGNING_KEY;
    const unsigned = buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }, new Date("2026-12-02T00:00:00Z"));
    assert.throws(() => storePostureReport(admin, JSON.stringify(unsigned), "u.json", "file"), /isn't signed, and this installation requires signed reports/);
    process.env.RMF_POSTURE_SIGNING_KEY = keyFile;
    const r3 = buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }, new Date("2026-12-03T00:00:00Z"));
    assert.equal(storePostureReport(admin, JSON.stringify(r3), "r3.json", "file").status, "imported", "signed by the trusted key");
    const { signature: _s, sha256: _h, ...body } = r3; void _s; void _h;
    const impostor = { ...sealed({ ...body, organization: "TEST Impostor", as_of: "2026-12-04T00:00:00.000Z" } as never) };
    const { signReport } = await import("../../src/lib/posture-report-core.ts");
    const signedImpostor = signReport(impostor, fsm.readFileSync(keyFile, "utf8"));
    assert.throws(() => storePostureReport(admin, JSON.stringify(signedImpostor), "i.json", "file"), /trusted for TEST Signing Org, not for TEST Impostor/);
    setRequireSigned(admin, false);
    untrustKey(admin, r.signature!.fingerprint);
    assert.ok(!trustedKeys().some((k) => k.organization === "TEST Signing Org"));
  } finally {
    if (was === undefined) delete process.env.RMF_POSTURE_SIGNING_KEY; else process.env.RMF_POSTURE_SIGNING_KEY = was;
    setRequireSigned(admin, false);
    fsm.rmSync(dir, { recursive: true, force: true });
  }
});

test("signed targets: the organization above signs them; below, the key is trusted and signed targets can be required", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const fsm = await import("node:fs"), os = await import("node:os"), pathm = await import("node:path");
  const { setPostureTargets, buildTargetsFile, storeUpstreamTargets, upstreamTargets, trustUpstreamKey, untrustKey, setRequireSigned, clearUpstreamTargets, signatureState, trustedKeyMap } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true });
  setSetting("org_name", "TEST Targets HQ");
  const dir = fsm.mkdtempSync(pathm.join(os.tmpdir(), "ramp-tsign-")), keyFile = pathm.join(dir, "k.pem");
  fsm.writeFileSync(keyFile, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
  const was = process.env.RMF_POSTURE_SIGNING_KEY;
  try {
    setPostureTargets(admin, { authorized: 90 }, new Set(["authorized"]));
    delete process.env.RMF_POSTURE_SIGNING_KEY;
    const unsigned = buildTargetsFile(admin, new Date("2026-12-01T00:00:00Z"));
    assert.equal(unsigned.signature, undefined);
    process.env.RMF_POSTURE_SIGNING_KEY = keyFile;
    const signed = buildTargetsFile(admin, new Date("2026-12-02T00:00:00Z"));
    assert.equal(signed.signature!.alg, "Ed25519");
    // Below: with signatures required, the unsigned file and the untrusted key are refused until the key is trusted.
    clearUpstreamTargets(admin);
    setRequireSigned(admin, true);
    assert.throws(() => storeUpstreamTargets(admin, JSON.stringify(unsigned), "file"), /aren't signed, and this installation requires signed files/);
    assert.throws(() => storeUpstreamTargets(admin, JSON.stringify(signed), "file"), /isn't trusted here/);
    setRequireSigned(admin, false);
    storeUpstreamTargets(admin, JSON.stringify(unsigned), "file");
    assert.equal(storeUpstreamTargets(admin, JSON.stringify(signed), "file").status, "imported", "the same targets newly signed are kept, so the signature counts");
    assert.equal(signatureState(upstreamTargets()!, trustedKeyMap()).state, "Unregistered key");
    trustUpstreamKey(admin);
    assert.equal(signatureState(upstreamTargets()!, trustedKeyMap()).state, "Trusted");
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Trusted a posture report signing key for TEST Targets HQ'"));
    setRequireSigned(admin, true);
    const newer = buildTargetsFile(admin, new Date("2026-12-03T00:00:00Z"));
    assert.equal(storeUpstreamTargets(admin, JSON.stringify(newer), "file").status, "unchanged", "signed by the trusted key, with the same targets and key");
    untrustKey(admin, signed.signature!.fingerprint);
  } finally {
    if (was === undefined) delete process.env.RMF_POSTURE_SIGNING_KEY; else process.env.RMF_POSTURE_SIGNING_KEY = was;
    setRequireSigned(admin, false);
    clearUpstreamTargets(admin);
    setPostureTargets(admin, {}, new Set());
    fsm.rmSync(dir, { recursive: true, force: true });
  }
});
