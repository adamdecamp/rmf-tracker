// STIG checklists across systems: the systems the user can see, each with its current checklists summed as its STIGs tab sums them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("STIG checklists across systems: visibility, disposed systems, superseded checklists, and the same sums as each system's tab", async () => {
  const { stigAcross, stigSummary, stigSummaries } = await import("../../src/lib/stig.ts");
  const bad = system("TEST stx cat1"), nr = system("TEST stx review"), clean = system("TEST stx clean"), none = system("TEST stx none"), hidden = system("TEST stx hidden"), gone = system("TEST stx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const cl = (sid: number, host: string, stig: string, o: { cat1?: number; cat2?: number; naf?: number; na?: number; nr?: number; superseded?: number; at?: string } = {}) => {
    const id = Number(run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1, open_cat2, naf, na, not_reviewed, superseded, imported_at) VALUES (?,?,?,'TEST STIG','CKLB','x.cklb',?,?,?,?,?,?,?,?)",
      sid, host, stig, `sha-${sid}-${host}-${stig}-${o.superseded ?? 0}`, o.cat1 ?? 0, o.cat2 ?? 0, o.naf ?? 0, o.na ?? 0, o.nr ?? 0, o.superseded ?? 0, o.at ?? "2026-11-01 10:00:00").lastInsertRowid);
    const n = (o.cat1 ?? 0) + (o.cat2 ?? 0) + (o.naf ?? 0) + (o.na ?? 0) + (o.nr ?? 0);
    for (let i = 0; i < n; i++) run("INSERT INTO stig_findings(checklist_id, vuln_id, severity, status) VALUES (?, ?, 'medium', 'Open')", id, `V-${i}`);
  };
  cl(bad, "web01", "A", { cat1: 2, cat2: 1, naf: 5, na: 1, at: "2026-09-01 08:00:00" });
  cl(bad, "WEB01", "B", { naf: 4 });
  cl(bad, "web01", "A", { cat1: 9, superseded: 1, at: "2026-01-01 00:00:00" });
  cl(nr, "db01", "A", { nr: 3, naf: 2 });
  cl(clean, "app01", "A", { naf: 7 });
  cl(gone, "x", "A", { cat1: 1 });

  const viewer = user({ name: "stx-view" }), admin = user({ name: "stx-admin", admin: true });
  for (const s of [bad, nr, clean, none]) role(viewer, s, "ISSO");
  const mine = stigAcross(viewer).filter((x) => x.s.name.startsWith("TEST stx"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST stx cat1", "TEST stx review", "TEST stx clean", "TEST stx none"], "CAT I, not reviewed, clean, none; hidden and disposed left out");
  for (const { s, sum } of mine) assert.deepEqual(sum, stigSummary(s.id), s.name);
  const b = mine[0].sum;
  assert.deepEqual([b.checklists, b.hosts, b.cat1, b.total, b.oldest], [2, 1, 2, 13, "2026-09-01 08:00:00"], "the superseded checklist doesn't count");

  const every = stigAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
  const of = stigSummaries();
  for (const id of [...every, gone]) assert.deepEqual(of(id), stigSummary(id), `stigSummaries for system ${id}, disposed ones too (the portfolio report shows them)`);
});

test("STIG reminders are gathered from each live system's current checklists, and not while the module is off", async () => {
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const bad = system("TEST str bad"), clean = system("TEST str clean"), gone = system("TEST str gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const ckl = (sid: number, sha: string, cat1: number, nr: number, superseded = 0) =>
    run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1, not_reviewed, superseded) VALUES (?, 'h', 'S', 'TEST', 'CKLB', 'x.cklb', ?, ?, ?, ?)", sid, sha, cat1, nr, superseded);
  ckl(bad, "sha-str-1", 2, 0); ckl(bad, "sha-str-2", 0, 3); ckl(bad, "sha-str-old", 9, 9, 1);
  ckl(clean, "sha-str-3", 0, 0); ckl(gone, "sha-str-4", 5, 5);
  const mine = () => gatherReminders().filter((r) => r.kind === "STIG" && r.system.startsWith("TEST str")).map((r) => `${r.system}: ${r.title.split(" on ")[0]}`).sort();
  assert.deepEqual(mine(), ["TEST str bad: 2 CAT I findings are open", "TEST str bad: 3 STIG rules have not been reviewed"],
    "summed over current checklists; the superseded one, the clean system and the disposed one aren't counted");
  try {
    setModules(null, MODULE_IDS.filter((x) => x !== "stigs"));
    assert.deepEqual(mine(), []);
  } finally { setModules(null, [...MODULE_IDS]); }
});
