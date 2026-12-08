// Vulnerability scans across systems: the systems the user can see, each with its current scan picture summed as its Scans tab sums it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

test("vulnerability scans across systems: visibility, disposed systems, superseded hosts, and the same summary as each system's tab", async () => {
  const { scanAcross, scanSummary, scanSummaries } = await import("../../src/lib/scan.ts");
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
});
