// Database-backed checks of features that need the whole server path: storage, permissions and isolation.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { get, run, all } from "../../src/lib/db.ts";
import { connector as loadConnector, identities, findings, pruneHistory } from "../../src/lib/integ.ts";
import { importFiles, syncWatched, checkWatchDir } from "../../src/lib/integ-connectors.ts";
import { setApplicability, decisionFor, mayDecide } from "../../src/lib/applicability.ts";
import { openCounts, linkFinding, linksForControl } from "../../src/lib/lib-findings.ts";
import { user, system, unit, role, unitRole, connector, count } from "./fixtures.ts";

const BS = String.fromCharCode(92);
const leef = (u: string, i: number, dst = "10.1.1.1") => `LEEF:1.0|Example Co|Example NAC|2.0|AUTH-FAIL|cat=TEST auth failure\tsev=5\tsrc=10.9.8.7\tdst=${dst}\tusrName=${u}\tdevTime=2026-11-30T09:00:0${i}Z`;
const old = (p: string) => { const t = new Date(Date.now() - 5 * 60_000); fs.utimesSync(p, t, t); };

test("watched folder: imports settled files once each, waits for ones being written, records failures, stays inside the root", () => {
  const admin = user({ admin: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ramp-watch-")), dir = path.join(root, "nac");
  fs.mkdirSync(dir);
  process.env.RMF_IMPORT_ROOT = root;
  try {
    const sys = system("TEST watch system");
    const cid = connector({ impl: "cef_leef", product: "cisco_ise", system_id: sys, config: { watchDir: dir } });
    fs.writeFileSync(path.join(dir, "a.log"), leef(`CORP${BS}pat`, 1)); old(path.join(dir, "a.log"));
    fs.writeFileSync(path.join(dir, "b.log"), "not an event at all"); old(path.join(dir, "b.log"));
    fs.writeFileSync(path.join(dir, "c.log"), leef("lee@corp.test", 2));                 // just written: waits
    fs.writeFileSync(path.join(dir, "d.log.part"), leef("x", 3)); old(path.join(dir, "d.log.part"));
    const m1 = syncWatched(admin, loadConnector(cid)!);
    assert.match(m1, /1 file\(s\) imported, 0 already imported, 1 failed \(b\.log: No line in the file is a CEF or LEEF event/);
    assert.match(m1, /1 still being written/);
    old(path.join(dir, "c.log"));
    const m2 = syncWatched(admin, loadConnector(cid)!);
    assert.match(m2, /1 file\(s\) imported, 1 already imported, 1 failed/, "a.log is not imported twice; b.log is retried and fails again");
    assert.equal(count("SELECT * FROM integ_runs WHERE connector_id = ? AND status = 'ok'", cid), 2);
    assert.equal(count("SELECT * FROM integ_runs WHERE connector_id = ? AND status = 'failed'", cid), 2);
    assert.ok(fs.existsSync(path.join(dir, "a.log")), "files are never moved or deleted");
    assert.equal(get<{ format: string }>("SELECT format FROM integ_runs WHERE connector_id = ? AND status = 'ok' ORDER BY id LIMIT 1", cid)!.format, "LEEF:1.0 event log");
    assert.throws(() => checkWatchDir(os.tmpdir()), /must be under/);
    assert.throws(() => checkWatchDir(path.join(root, "missing")), /doesn't exist/);
    delete process.env.RMF_IMPORT_ROOT;
    assert.throws(() => syncWatched(admin, loadConnector(cid)!), /Watched folders are off/);
  } finally { delete process.env.RMF_IMPORT_ROOT; fs.rmSync(root, { recursive: true, force: true }); }
});

test("identities: an account is seen only through findings on systems the user can see, and counted from those only", () => {
  const admin = user({ admin: true }), onA = user(), onB = user();
  const a = system("TEST identity A"), b = system("TEST identity B");
  role(onA, a, "ISSO"); role(onB, b, "ISSO");
  const ca = loadConnector(connector({ impl: "cef_leef", product: "cisco_ise", system_id: a }))!;
  const cb = loadConnector(connector({ impl: "cef_leef", product: "cisco_ise", system_id: b }))!;
  // Addresses no other test uses: assets match by address within an environment, across connectors.
  importFiles(admin, ca, [{ name: "a.log", data: Buffer.from([leef(`CORP${BS}shared`, 1, "10.20.0.1"), leef(`CORP${BS}only.a`, 2, "10.20.0.1")].join("\n")) }], { preview: false, force: false });
  importFiles(admin, cb, [{ name: "b.log", data: Buffer.from(leef(`CORP${BS}shared`, 3, "10.21.0.1")) }], { preview: false, force: false });
  const by = (u: Parameters<typeof identities>[0]) => new Map(identities(u, {}).filter((r) => /shared|only\.a/.test(r.account)).map((r) => [r.account, r.findings]));
  assert.deepEqual(by(admin), new Map([["shared", 2], ["only.a", 1]]));
  assert.deepEqual(by(onA), new Map([["shared", 1], ["only.a", 1]]));
  assert.deepEqual(by(onB), new Map([["shared", 1]]), "an account named only on another system is not shown");
  const shared = get<{ id: number }>("SELECT id FROM integ_identities WHERE account = 'shared'")!.id;
  assert.equal(findings(onB, { identity: shared }).length, 1);
  assert.equal(findings(admin, { identity: shared }).length, 2);
});

test("library control counts and links never reveal findings on systems the user can't see", () => {
  const admin = user({ admin: true }), viewer = user();
  const a = system("TEST counts A"), b = system("TEST counts B");
  role(viewer, a, "ISSO");
  const cid = Number(run("INSERT INTO lib_controls(ref, title) VALUES ('TEST-ISO-1', 'TEST control')").lastInsertRowid);
  for (const [sys, dst] of [[a, "10.3.3.3"], [b, "10.4.4.4"]] as const) {
    const c = loadConnector(connector({ impl: "cef_leef", product: "cisco_ise", system_id: sys }))!;
    importFiles(admin, c, [{ name: `${sys}.log`, data: Buffer.from(leef("svc", 1, dst)) }], { preview: false, force: false });
    const f = get<{ id: number }>("SELECT id FROM integ_findings WHERE system_id = ? ORDER BY id DESC", sys)!;
    linkFinding(admin, cid, f.id, "TEST");
  }
  assert.equal(openCounts(admin).get(cid), 2);
  assert.equal(openCounts(viewer).get(cid), 1);
  const l = linksForControl(viewer, cid);
  assert.equal(l.rows.length, 1); assert.equal(l.partial, true); assert.equal("hidden" in l, false, "no count of hidden links");
  assert.throws(() => linkFinding(viewer, cid, 1, "x"), /Only an administrator/);
});

test("applicability: business units pass decisions down, systems override, the assessment guard follows, and unit roles decide", async () => {
  const admin = user({ admin: true }), unitIssm = user(), stranger = user();
  const agency = unit("TEST Agency"), division = unit("TEST Division", agency), other = unit("TEST Other");
  const sys = system("TEST card system", division), plain = system("TEST plain system", division);
  unitRole(unitIssm, agency, "ISSM");
  const base = { family: "pci-dss", rationale: "", source: "", review_by: "" };
  setApplicability(admin, { ...base, system_id: null, unit_id: null, decision: "Applies", rationale: "TEST org policy" });
  setApplicability(unitIssm, { ...base, system_id: null, unit_id: division, decision: "Does not apply", rationale: "TEST no card data in the division" });
  assert.throws(() => setApplicability(unitIssm, { ...base, system_id: null, unit_id: other, decision: "Applies", rationale: "x" }), /business unit or one above it/);
  assert.throws(() => setApplicability(stranger, { ...base, system_id: null, unit_id: division, decision: "Applies", rationale: "x" }), /Only an administrator/);
  assert.equal(mayDecide(unitIssm, { system_id: null, unit_id: division }), true, "a role on a unit above counts");
  setApplicability(admin, { ...base, system_id: sys, unit_id: null, decision: "Applies", rationale: "TEST this system takes cards" });
  assert.deepEqual(decisionFor("pci-dss", sys), { decision: "Applies", rationale: "TEST this system takes cards", from: "this system", reassess_months: null });
  assert.deepEqual(decisionFor("pci-dss", plain), { decision: "Does not apply", rationale: "TEST no card data in the division", from: "TEST Division", reassess_months: null });
  assert.equal(decisionFor("pci-dss", null)!.from, "the organization");
  // The same family, scope and decision again replaces rather than duplicates.
  setApplicability(admin, { ...base, system_id: null, unit_id: division, decision: "Does not apply", rationale: "TEST restated" });
  assert.equal(count("SELECT * FROM profile_applicability WHERE family = 'pci-dss' AND unit_id = ?", division), 1);
  // The guard on starting an assessment uses the inherited decision.
  const { importProfile } = await import("../../src/lib/profiles.ts");
  const { createAssessment } = await import("../../src/lib/profile-assess.ts");
  const csv = "ID,Title,Text\n1.1,TEST requirement,TEST text\n";
  const p = importProfile(admin, { family: "pci-dss", title: "TEST PCI", publisher: "TEST", edition: "test-1", kind: "Industry security standard", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" }, { name: "p.csv", data: Buffer.from(csv) });
  const mk = (system_id: number) => createAssessment(admin, { profile_id: p.id, system_id, name: "TEST", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  assert.throws(() => mk(plain), /not applying to this system \(decided for TEST Division\)/);
  assert.ok(mk(sys).id > 0);
});

test("retention removes only settled, unreferenced findings past the period, and counts first when asked", () => {
  const admin = user({ admin: true });
  const sys = system("TEST retention");
  const c = loadConnector(connector({ impl: "cef_leef", product: "cisco_ise", system_id: sys }))!;
  importFiles(admin, c, [{ name: "r.log", data: Buffer.from([leef("r1", 1, "10.5.5.1"), leef("r2", 2, "10.5.5.2"), leef("r3", 3, "10.5.5.3")].join("\n")) }], { preview: false, force: false });
  const ids = all<{ id: number }>("SELECT id FROM integ_findings WHERE system_id = ? ORDER BY id", sys).map((r) => r.id);
  assert.equal(ids.length, 3);
  run(`UPDATE integ_findings SET status = 'False positive', updated_at = '2020-01-01 00:00:00' WHERE id IN (${ids.join(",")})`);
  run("UPDATE integ_findings SET status = 'Open' WHERE id = ?", ids[2]);
  const ctl = Number(run("INSERT INTO lib_controls(ref, title) VALUES ('TEST-RET-1', 'TEST')").lastInsertRowid);
  linkFinding(admin, ctl, ids[1], "TEST keeps it");
  const check = pruneHistory(admin, 365, false);
  assert.equal(check.findings, 1);
  assert.equal(count(`SELECT * FROM integ_findings WHERE id IN (${ids.join(",")})`), 3, "check only changes nothing");
  pruneHistory(admin, 365, true);
  assert.deepEqual(all<{ id: number }>(`SELECT id FROM integ_findings WHERE id IN (${ids.join(",")}) ORDER BY id`).map((r) => r.id), [ids[1], ids[2]], "the linked and the open finding stay");
  assert.equal(count("SELECT * FROM integ_obs WHERE finding_id = ?", ids[0]), 0, "observations go with it");
  assert.throws(() => pruneHistory(admin, 30, false), /90 to 3,650/);
});

test("Configuration Manager import: three class files together give assets, the client check and missing updates", () => {
  const admin = user({ admin: true });
  const c = loadConnector(connector({ impl: "mecm_json", product: "mecm", system_id: system("TEST mecm") }))!;
  const sys = { value: [{ ResourceID: 4242001, Name: "MECMTEST01", NetbiosName: "MECMTEST01", IPAddresses: ["10.77.0.1"], Client: 1, Active: 1, Obsolete: 0 }] };
  const comp = [{ CI_ID: 9001, MachineID: 4242001, Status: 2 }];
  const upd = { value: [{ CI_ID: 9001, ArticleID: "5999001", LocalizedDisplayName: "Test update (KB5999001)", SeverityName: "Important" }] };
  importFiles(admin, c, [
    { name: "systems.json", data: Buffer.from("﻿" + JSON.stringify(sys)) },
    { name: "compliance.json", data: Buffer.from(JSON.stringify(comp)) },
    { name: "updates.json", data: Buffer.from(JSON.stringify(upd)) },
  ], { preview: false, force: false });
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", c.id), 1, "the required update");
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.severity = 'high' AND f.title LIKE '%KB5999001%'", c.id), 1);
});
