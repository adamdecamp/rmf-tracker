// Remediation timelines set by an administrator: logged, used for new security tool finding due dates, and the agency
// references shown only for modules that are on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, all } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("timelines saved and logged; a new critical finding is due by the critical timeline; references follow the modules", async () => {
  const { remediationTimelines, saveRemediationTimelines, timelineReferences } = await import("../../src/lib/remediation.ts");
  const { DEFAULT_TIMELINES } = await import("../../src/lib/remediation-core.ts");
  const { recompute } = await import("../../src/lib/integ.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const admin = user({ admin: true });
  const finding = (key: string) => {
    const id = Number(run("INSERT INTO integ_findings(type, fkey, title, first_seen, status) VALUES ('vulnerability', ?, 'TEST vuln', '2026-01-01 00:00:00', 'Open')", key).lastInsertRowid);
    run(`INSERT INTO integ_obs(okey, finding_id, product, family, source_id, type, title, severity, ingested_at, state, provenance, confidence)
      VALUES (?, ?, 'TEST', 'scanner', ?, 'vulnerability', 'TEST vuln', 'critical', datetime('now'), 'open', 'test', 'high')`, key, id, key);
    recompute(id);
    return get<{ due_date: string }>("SELECT due_date FROM integ_findings WHERE id = ?", id)!.due_date;
  };
  try {
    assert.equal(finding("TEST-REM-1"), "2026-01-31", "default: 30 days for critical");
    const n = saveRemediationTimelines(admin, { poam: { ...DEFAULT_TIMELINES.poam, High: 15 }, findings: { ...DEFAULT_TIMELINES.findings, critical: 15 } });
    assert.equal(n, 2);
    assert.equal(remediationTimelines().findings.critical, 15);
    assert.equal(finding("TEST-REM-2"), "2026-01-16", "15 days now");
    const log = all<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Set remediation timelines' ORDER BY id DESC LIMIT 1")[0];
    assert.match(log.details, /POA&M High: 30 -> 15 days/); assert.match(log.details, /Finding critical: 30 -> 15 days/);
    assert.equal(saveRemediationTimelines(admin, remediationTimelines()), 0, "no change, no log entry");
    // Scan findings: a CAT I plugin (as High) is due 15 days after first detection, and SI-2's evidence says so.
    const { vulnsByPlugin, scanResults } = await import("../../src/lib/scan.ts");
    const sid = system("TEST remediation scans");
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'r.nessus', ?, 1)", sid, `sha-rem-${sid}`).lastInsertRowid);
    const hid = Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, credentialed, scan_end) VALUES (?,?,?,?,1,datetime('now'))", imp, sid, "h1", "h1").lastInsertRowid);
    run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 99101, 'TEST plugin', 3, 'high', '2026-11-01')", hid);
    run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 99102, 'TEST plugin 2', 2, 'medium', '2026-11-01')", hid);
    const g = vulnsByPlugin(sid);
    assert.equal(g.find((x) => x.plugin_id === 99101)!.due, "2026-11-16");
    assert.equal(g.find((x) => x.plugin_id === 99102)!.due, "2027-01-30", "CAT II as Moderate: still 90 days");
    assert.match(scanResults(sid).find((r) => r.control === "si-2")!.evidence, /CAT I 15, CAT II 90, CAT III 180 days/);
    setModules(null, [...MODULE_IDS]);
    assert.deepEqual(timelineReferences().map((r) => r.source.split(" ")[0]).sort(), ["DHS", "FedRAMP"]);
    setModules(null, MODULE_IDS.filter((x) => x !== "dhs" && x !== "fedramp"));
    assert.deepEqual(timelineReferences(), []);
  } finally {
    setModules(null, [...MODULE_IDS]);
    saveRemediationTimelines(admin, DEFAULT_TIMELINES);
  }
});

test("POA&M items scheduled beyond the remediation timeline: counted on the organization view and in the metrics", async () => {
  const { remediationTimelines, saveRemediationTimelines } = await import("../../src/lib/remediation.ts");
  const { DEFAULT_TIMELINES } = await import("../../src/lib/remediation-core.ts");
  const { orgPoamItems, summarize, applyFilter, readFilter } = await import("../../src/lib/poam-org.ts");
  const { orgMetrics } = await import("../../src/lib/metrics.ts");
  const { unit } = await import("./fixtures.ts");
  const admin = user({ admin: true });
  const u = unit("TEST beyond timeline unit"), sid = system("TEST beyond timeline system", u);
  const today = new Date().toISOString().slice(0, 10);
  run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion, created_at) VALUES (?, 'TEST late plan', 'High', 'Open', date('now', '+30 days'), datetime('now', '-60 days'))", sid);
  run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion, created_at) VALUES (?, 'TEST on plan', 'Moderate', 'Open', date('now', '+30 days'), datetime('now'))", sid);
  const beyondMetric = () => orgMetrics(admin, u, false).flatMap((g) => g.metrics).find((m) => m.key === "poam_beyond_timeline")!;
  try {
    const items = orgPoamItems(admin, u);
    assert.equal(summarize(items, today, remediationTimelines()).beyond, 1);
    assert.deepEqual(applyFilter(items, readFilter({ beyond: "1" }), today, remediationTimelines()).map((i) => i.weakness), ["TEST late plan"]);
    assert.deepEqual([beyondMetric().value, beyondMetric().of], [1, 2]);
    saveRemediationTimelines(admin, { ...DEFAULT_TIMELINES, poam: { ...DEFAULT_TIMELINES.poam, High: 120 } });
    assert.equal(beyondMetric().value, 0, "a longer High timeline covers it");
  } finally {
    saveRemediationTimelines(admin, DEFAULT_TIMELINES);
  }
});
