// Personnel security records against the database: who holds a role on a system, what a disabled account still owes,
// and the all-or-nothing spreadsheet import.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { systemPersonnel, disabledPersonnel, disabledRoleHolders, importPersonnel, exportPersonnel, personRecord, personnelCounts } from "../../src/lib/personnel.ts";
import { user, system, role, unit, unitRole, count } from "./fixtures.ts";

const classify = (sid: number, c: string) => run("INSERT INTO registrations(system_id, classification) VALUES (?,?)", sid, c);
const record = (uid: number, o: Record<string, string | number | null>) => {
  run("INSERT INTO personnel_security(user_id) VALUES (?)", uid);
  for (const [k, v] of Object.entries(o)) run(`UPDATE personnel_security SET ${k} = ? WHERE user_id = ?`, v, uid);
};

test("systemPersonnel checks active role holders, direct and through a unit, against the classification", () => {
  const u = unit("PERS UNIT");
  const sid = system("PERS SECRET", u);
  classify(sid, "Secret");
  const cleared = user(), lacking = user(), viaUnit = user(), off = user();
  role(cleared, sid, "ISSO"); role(cleared, sid, "SO");
  role(lacking, sid, "ISSO");
  unitRole(viaUnit, u, "ISSM");
  role(off, sid, "ISSO");
  run("UPDATE users SET active = 0 WHERE id = ?", off.id);
  record(cleared.id, { eligibility: "Secret", investigation: "Tier 3", investigated_on: "2024-01-02", nda_signed_on: "2024-01-03" });
  record(lacking.id, { eligibility: "Confidential", investigation: "Tier 3", nda_signed_on: "2024-01-03" });

  const p = systemPersonnel(sid);
  assert.equal(p.classification, "Secret");
  assert.deepEqual(p.rows.map((r) => r.user_id).sort(), [cleared.id, lacking.id, viaUnit.id].sort(), "disabled accounts are left out");
  const row = (id: number) => p.rows.find((r) => r.user_id === id)!;
  assert.equal(row(cleared.id).roles.split(", ").sort().join(", "), "ISSO, SO", "one row per person with every role");
  assert.equal(row(cleared.id).check.tone, "ok");
  assert.equal(row(lacking.id).check.tone, "bad");
  assert.match(row(lacking.id).check.problems.join(" "), /needs Secret/);
  assert.match(row(viaUnit.id).check.problems.join(" "), /No personnel security record/, "a unit role holder is checked too");
  assert.equal(p.bad, 2);

  const c = personnelCounts(sid);
  assert.equal(c.classified, true);
  assert.equal(c.holders, 3);
  assert.equal(c.notCleared, 2);
  assert.equal(c.unscreened, 1, "only the person with no record lacks an investigation");
  assert.equal(c.noSf312, 1);
  assert.equal(c.disabledRoles, 1);
});

test("an unclassified system needs no eligibility", () => {
  const sid = system("PERS UNCLASS");
  classify(sid, "Unclassified");
  const a = user();
  role(a, sid, "ISSO");
  const p = systemPersonnel(sid);
  assert.equal(p.rows[0].check.tone, "ok");
  assert.equal(personnelCounts(sid).classified, false);
});

test("disabledRoleHolders lists a role held both directly and through a unit once", () => {
  const u = unit("PERS DUP UNIT");
  const sid = system("PERS DUP", u);
  const gone = user();
  role(gone, sid, "ISSO");
  unitRole(gone, u, "ISSO");
  unitRole(gone, u, "ISSM");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  const rows = disabledRoleHolders(sid);
  assert.deepEqual(rows.map((r) => `${r.role}:${r.unit ?? ""}`), ["ISSM:PERS DUP UNIT", "ISSO:"], "the direct ISSO role is kept, the unit copy dropped");
});

test("disabledPersonnel lists only disabled accounts with something left to do", () => {
  const sid = system("PERS LEAVERS");
  classify(sid, "Secret");
  const done = user(), owes = user(), active = user();
  run("UPDATE users SET active = 0 WHERE id IN (?, ?)", done.id, owes.id);
  record(done.id, { nda_signed_on: "2023-01-01", debriefed_on: "2025-01-01" });
  record(owes.id, { nda_signed_on: "2023-01-01" });
  role(owes, sid, "ISSO");
  run("INSERT INTO poam_items(system_id, weakness, status, owner_id) VALUES (?, 'PERS weakness', 'Open', ?)", sid, owes.id);
  role(active, sid, "SO");

  const list = disabledPersonnel();
  const ids = list.map((u) => u.id);
  assert.ok(!ids.includes(done.id), "debriefed with no roles or owned items: nothing left");
  assert.ok(!ids.includes(active.id), "active accounts aren't listed");
  const o = list.find((u) => u.id === owes.id)!;
  assert.ok(o, "a disabled account with a role, an owned item and no debriefing is listed");
  assert.equal(o.systems, 1);
  assert.equal(o.own_poams, 1);
  assert.equal(o.owned, 1);
  assert.ok(o.problems.length >= 2, o.problems.join(" | "));
});

test("importPersonnel is admin only, all or nothing, and checkOnly changes nothing", () => {
  const admin = user({ admin: true }), plain = user();
  const a = user(), b = user();
  const head = ["Username", "Eligibility", "Investigation", "SF 312 Signed"];
  const good = [head, [a.username, "Secret", "Tier 3", "2024-02-01"], [b.username, "Interim Top Secret", "Tier 5", ""]];
  assert.throws(() => importPersonnel(plain, good, false), /Only an administrator/);

  const bad = [head, [a.username, "Secret", "Tier 3", "2024-02-01"], ["no-such-user", "Secret", "", ""]];
  assert.throws(() => importPersonnel(admin, bad, false), /Nothing was imported.*no account with username no-such-user/);
  assert.equal(personRecord(a.id), undefined, "a bad row stops the good ones too");

  const check = importPersonnel(admin, good, true);
  assert.match(check, /^Check only, nothing changed: 2 record\(s\) to add/);
  assert.equal(personRecord(a.id), undefined);

  assert.match(importPersonnel(admin, good, false), /^Imported: 2 record\(s\) added, 0 updated/);
  assert.equal(personRecord(a.id)!.eligibility, "Secret");
  assert.equal(personRecord(a.id)!.nda_signed_on, "2024-02-01");
  assert.equal(personRecord(b.id)!.eligibility, "Top Secret");
  assert.equal(personRecord(b.id)!.interim, 1, "an Interim eligibility cell sets interim");
  assert.equal(personRecord(b.id)!.updated_by, admin.id);

  const again = importPersonnel(admin, good, false);
  assert.match(again, /0 record\(s\) added, 0 updated/);
  assert.match(again, /2 row\(s\) match the records already/);

  assert.match(importPersonnel(admin, [head, [a.username, "Top Secret", "Tier 5", "2024-02-01"]], true), /Changes: .*eligibility Secret → Top Secret/);
  const audit = get<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Imported personnel security records' ORDER BY id DESC LIMIT 1");
  assert.ok(audit && !/Secret/.test(audit.details), "the audit entry names counts and columns, not clearance details");
});

test("a blank exported row for an account with no record creates nothing", () => {
  const admin = user({ admin: true }), a = user();
  const before = count("SELECT 1 FROM personnel_security");
  const lines = exportPersonnel().trim().split(/\r?\n/).map((l) => l.split(","));
  const head = lines[0], mine = lines.find((r) => r[0] === a.username)!;
  assert.ok(mine, "every account is exported");
  assert.match(importPersonnel(admin, [head, mine], false), /blank row\(s\) for accounts without a record skipped/);
  assert.equal(count("SELECT 1 FROM personnel_security"), before);
  assert.equal(personRecord(a.id), undefined);
});
