// Vulnerability scans across systems: the systems the user can see, each with its current scan picture summed as its Scans tab sums it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

test("vulnerability scans across systems: visibility, disposed systems, superseded hosts, and the same summary as each system's tab", async () => {
  const { scanAcross, scanSummary, scanSummaries, scanAttention } = await import("../../src/lib/scan.ts");
  const late = system("TEST scx late"), stale = system("TEST scx stale"), clean = system("TEST scx clean"), none = system("TEST scx none"), hidden = system("TEST scx hidden"), gone = system("TEST scx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  let n = 0;
  const host = (sid: number, key: string, o: { end?: string | null; cred?: number; superseded?: number } = {}) => {
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', ?, 1)", sid, `sha-scx-${++n}`).lastInsertRowid);
    return Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, credentialed, scan_end, superseded) VALUES (?,?,?,?,?,?,?)", imp, sid, key, key, o.cred ?? 1, o.end === undefined ? ago(2) : o.end, o.superseded ?? 0).lastInsertRowid);
  };
  const vuln = (hid: number, plugin: number, cat: string, firstSeenDaysAgo: number, exploit = 0) =>
    run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen, exploit) VALUES (?,?,?,?,?,?,?)", hid, plugin, `TEST plugin ${plugin}`, cat === "high" ? 3 : cat === "medium" ? 2 : 1, cat, ago(firstSeenDaysAgo).slice(0, 10), exploit);

  // Past the CAT I window on two hosts (one plugin), a CAT II still in its window, and an old superseded host that doesn't count.
  const a = host(late, "web01"), b = host(late, "web02", { cred: 0 });
  vuln(a, 99001, "high", 60, 1); vuln(b, 99001, "high", 45); vuln(a, 99002, "medium", 10);
  const old = host(late, "web01", { end: ago(90), superseded: 1 });
  vuln(old, 99003, "high", 200);
  // A host not scanned in 30 days, and one with no end time.
  host(stale, "db01", { end: ago(45) }); host(stale, "db02", { end: null });
  vuln(host(clean, "app01"), 99004, "low", 5);
  vuln(host(gone, "x"), 99005, "high", 90);

  const viewer = user({ name: "scx-view" }), admin = user({ name: "scx-admin", admin: true });
  for (const s of [late, stale, clean, none]) role(viewer, s, "ISSO");
  const mine = scanAcross(viewer).filter((x) => x.s.name.startsWith("TEST scx"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST scx late", "TEST scx stale", "TEST scx clean", "TEST scx none"], "past date, not scanned lately, the rest, no scans; hidden and disposed left out");
  for (const { s, sum } of mine) assert.deepEqual(sum, scanSummary(s.id), s.name);
  const l = mine[0].sum;
  assert.deepEqual([l.hosts, l.credentialed, l.cat1, l.cat2, l.plugins, l.overdue, l.overdueCat1, l.exploitable], [2, 1, 2, 1, 2, 1, 1, 1], "the superseded host's finding doesn't count");
  assert.equal(mine[1].sum.stale, 2);

  const every = scanAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
  const of = scanSummaries();
  for (const id of [...every, gone]) assert.deepEqual(of(id), scanSummary(id), `scanSummaries for system ${id}, disposed ones too (the portfolio report shows them)`);
  const att = scanAttention();
  for (const id of [...every, gone]) { const s = scanSummary(id); assert.deepEqual(att(id), { overdue: s.overdue, stale: s.stale }, `scanAttention for system ${id}`); }
});

test("a scan summary read from the summary columns counts what the full plugin groups on the Scans tab count", async () => {
  const { scanSummary, scanSummaries, scanAttention, vulnsByPlugin } = await import("../../src/lib/scan.ts");
  const sid = system("TEST scx lean");
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', 'sha-scx-lean', 2)", sid).lastInsertRowid);
  const host = (key: string) => Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, credentialed, scan_end) VALUES (?,?,?,?,1,?)", imp, sid, key, key, ago(1)).lastInsertRowid);
  const a = host("lean01"), b = host("lean02");
  const vuln = (hid: number, plugin: number, cat: string, days: number, o: { cves?: string[]; iavm?: string[]; exploit?: number } = {}) =>
    run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen, exploit, cves, iavm, synopsis, solution, output) VALUES (?,?,?,3,?,?,?,?,?,?,?,?)",
      hid, plugin, `TEST lean ${plugin}`, cat, ago(days).slice(0, 10), o.exploit ?? 0, JSON.stringify(o.cves ?? []), JSON.stringify(o.iavm ?? []), "synopsis ".repeat(20), "solution ".repeat(20), "output\n".repeat(500));
  vuln(a, 98001, "high", 40, { cves: ["CVE-2021-44228"], exploit: 1 }); vuln(b, 98001, "high", 20, { cves: ["CVE-2021-44228", "CVE-2021-45046"] });
  vuln(a, 98002, "medium", 200, { iavm: ["2024-A-0001"] }); vuln(b, 98003, "low", 3);
  const sum = scanSummary(sid), g = vulnsByPlugin(sid);
  assert.deepEqual([sum.plugins, sum.overdue, sum.overdueCat1, sum.exploitable, sum.kev, sum.iavmTracked, sum.instances],
    [g.length, g.filter((x) => x.overdue).length, g.filter((x) => x.overdue && x.cat === "high").length, g.filter((x) => x.exploit).length, g.filter((x) => x.kev.length).length, g.filter((x) => x.dueBasis.startsWith("IAV")).length, 4]);
  assert.deepEqual([sum.plugins, sum.overdue, sum.exploitable], [3, 2, 1], "the CAT I plugin past its window on its earlier host, the old CAT II");
  assert.deepEqual(scanSummaries()(sid), sum);
  assert.deepEqual(scanAttention()(sid), { overdue: sum.overdue, stale: sum.stale }, "grouped in SQL: the earliest first seen with the worst category, and the IAVM and CVE lists");
});

test("scanAttention: a plugin is overdue from its earliest host's first-seen date and its worst category, as on the Scans tab", async () => {
  const { scanSummary, scanAttention } = await import("../../src/lib/scan.ts");
  const sid = system("TEST scx mixed");
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', 'sha-scx-mixed', 2)", sid).lastInsertRowid);
  const host = (key: string) => Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, credentialed, scan_end) VALUES (?,?,?,?,1,?)", imp, sid, key, key, ago(1)).lastInsertRowid);
  const a = host("mix01"), b = host("mix02");
  // Neither finding is past its own window (CAT III seen 60 days ago, CAT I seen a day ago), but the plugin is: the CAT I window from 60 days ago.
  run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 97001, 'TEST mixed', 1, 'low', ?)", a, ago(60).slice(0, 10));
  run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 97001, 'TEST mixed', 3, 'high', ?)", b, ago(1).slice(0, 10));
  const sum = scanSummary(sid);
  assert.equal(sum.overdue, 1);
  assert.deepEqual(scanAttention()(sid), { overdue: 1, stale: 0 });
});

test("scan reminders are gathered from each live system's current scans, and not while the module is off", async () => {
  const { scanAttention } = await import("../../src/lib/scan.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const late = system("TEST scr late"), clean = system("TEST scr clean"), gone = system("TEST scr gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const host = (sid: number, key: string, end: string) => {
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', ?, 1)", sid, `sha-scr-${key}`).lastInsertRowid);
    return Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, credentialed, scan_end) VALUES (?,?,?,?,1,?)", imp, sid, key, key, end).lastInsertRowid);
  };
  const old = host(late, "scr01", ago(45)), cur = host(clean, "scr02", ago(1)), g = host(gone, "scr03", ago(45));
  run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 97101, 'TEST old', 3, 'high', ?)", old, ago(60).slice(0, 10));
  run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 97102, 'TEST new', 1, 'low', ?)", cur, ago(1).slice(0, 10));
  run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 97101, 'TEST old', 3, 'high', ?)", g, ago(60).slice(0, 10));
  assert.deepEqual(scanAttention()(late), { overdue: 1, stale: 1 });
  const mine = () => gatherReminders().filter((r) => r.kind === "Vulnerability scan" && r.system.startsWith("TEST scr")).map((r) => `${r.system}: ${r.title.split(" (")[0]}`).sort();
  assert.deepEqual(mine(), ["TEST scr late: 1 host has not been scanned in 30 days", "TEST scr late: 1 vulnerability is past the remediation date on the current scans"],
    "the clean system and the disposed one aren't reminded");
  try {
    setModules(null, MODULE_IDS.filter((x) => x !== "scans"));
    assert.deepEqual(mine(), []);
  } finally { setModules(null, [...MODULE_IDS]); }
});

test("scanCounts gives what scanSummary gives for hosts, staleness, CAT I, overdue and KEV, from grouped queries", async () => {
  const { scanSummary, scanCounts, scanAttention } = await import("../../src/lib/scan.ts");
  const sid = system("TEST scc counts"), empty = system("TEST scc empty");
  run("INSERT OR REPLACE INTO kev_catalog(cve, vendor, product, name, added, due, action, ransomware) VALUES ('CVE-2099-0001', 'TEST', 'TEST', 'TEST', ?, ?, 'Patch', 0)", ago(400).slice(0, 10), ago(380).slice(0, 10));
  run("INSERT OR REPLACE INTO kev_catalog(cve, vendor, product, name, added, due, action, ransomware) VALUES ('CVE-2099-0002', 'TEST', 'TEST', 'TEST', ?, ?, 'Patch', 0)", ago(1).slice(0, 10), ago(-20).slice(0, 10));
  try {
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', 'sha-scc', 3)", sid).lastInsertRowid);
    const host = (key: string, end: string | null, superseded = 0) => Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, credentialed, scan_end, superseded) VALUES (?,?,?,?,1,?,?)", imp, sid, key, key, end, superseded).lastInsertRowid);
    const a = host("scc01", ago(1)), b = host("scc02", ago(45)), c = host("scc03", null), old = host("scc04", ago(90), 1);
    const f = (h: number, plugin: number, cat: string, seen: number, cves = "[]") =>
      run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen, cves) VALUES (?, ?, 'TEST p', 3, ?, ?, ?)", h, plugin, cat, ago(seen).slice(0, 10), cves);
    f(a, 98001, "high", 2); f(b, 98001, "high", 60); // CAT I, overdue from the earliest host
    f(a, 98002, "low", 2, '["CVE-2099-0001"]'); // on KEV and past the KEV due date
    f(c, 98003, "medium", 1, '["CVE-2099-0002"]'); // on KEV, not yet due
    f(c, 98004, "medium", 5);
    f(old, 98005, "high", 400); // superseded host: not counted
    const s = scanSummary(sid), got = scanCounts()(sid);
    assert.deepEqual(got, { hosts: s.hosts, stale: s.stale, cat1: s.cat1, overdue: s.overdue, kev: s.kev, kevOverdue: s.kevOverdue });
    assert.deepEqual(got, { hosts: 3, stale: 2, cat1: 2, overdue: 2, kev: 2, kevOverdue: 1 });
    assert.deepEqual(scanAttention()(sid), { overdue: 2, stale: 2 });
    assert.deepEqual(scanCounts()(empty), { hosts: 0, stale: 0, cat1: 0, overdue: 0, kev: 0, kevOverdue: 0 });
  } finally { run("DELETE FROM kev_catalog WHERE cve LIKE 'CVE-2099-%'"); }
});
