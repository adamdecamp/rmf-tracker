// Account roster import and export (AC-2): a check changes nothing, any error imports nothing,
// an import creates and updates accounts and adds roles, and an exported roster imports back unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { importRoster, exportRoster, HEAD } from "../../src/lib/roster.ts";
import { user, system, unit, role, count } from "./fixtures.ts";

const admin = user({ admin: true });
const sys = system("Roster Test Mission App");
const sys2 = system("Roster Test Second App");
const hq = unit("Roster Test HQ");
const csvRows = (text: string) => text.trim().split(/\r\n/).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.slice(0, HEAD.length).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')));
const userId = (name: string) => get<{ id: number }>("SELECT id FROM users WHERE username = ?", name)?.id;

test("only an administrator can import", () => {
  assert.throws(() => importRoster(user(), [[...HEAD]], true), /Only an administrator/);
});

test("a check changes nothing, and any error imports nothing", () => {
  const before = count("SELECT id FROM users");
  const rows = [[...HEAD], ["roster.new1", "New One", "new1@example.mil", "", "", "Roster Test Mission App:ISSO", "Roster Test HQ:VIEW"]];
  assert.match(importRoster(admin, rows, true), /^Check only, nothing changed: 1 account\(s\) to create/);
  assert.equal(count("SELECT id FROM users"), before);
  assert.throws(() => importRoster(admin, [...rows, ["roster.new2", "", "", "", "", "No Such System:VIEW", ""]], false), /Nothing was imported. 1 problem\(s\): Row 3: no system named/);
  assert.equal(count("SELECT id FROM users"), before);
  assert.equal(userId("roster.new1"), undefined);
});

test("an import creates accounts, updates empty fields, and adds system and unit roles", () => {
  const existing = user({ name: "rosterold" });
  role(existing, sys, "VIEW");
  const msg = importRoster(admin, [[...HEAD],
    ["roster.new3", "New Three", "new3@example.mil", "2222222222", "", "Roster Test Mission App:ISSO", "Roster Test HQ:VIEW; roster test hq:VIEW"],
    [existing.username, "", "old@example.mil", "", "", "Roster Test Mission App:VIEW; Roster Test Second App:SCA", ""],
  ], false);
  assert.match(msg, /^Imported: 1 account\(s\) created, 1 updated, 2 system role\(s\) and 1 unit role\(s\) granted, 0 unchanged\./);
  const id = userId("roster.new3")!;
  const u = get<{ display_name: string; email: string; cert_edipi: string; is_admin: number; active: number; cert_bound_at: string | null }>("SELECT display_name, email, cert_edipi, is_admin, active, cert_bound_at FROM users WHERE id = ?", id)!;
  assert.equal(u.display_name, "New Three");
  assert.equal(u.cert_edipi, "2222222222");
  assert.ok(u.cert_bound_at);
  assert.equal(u.is_admin, 0, "an import never grants administrator rights");
  assert.equal(count("SELECT 1 FROM system_roles WHERE user_id = ? AND system_id = ? AND role = 'ISSO'", id, sys), 1);
  assert.equal(count("SELECT 1 FROM org_roles WHERE user_id = ? AND org_unit_id = ? AND role = 'VIEW'", id, hq), 1);
  assert.equal(get<{ email: string }>("SELECT email FROM users WHERE id = ?", existing.id)!.email, "old@example.mil");
  assert.equal(count("SELECT 1 FROM system_roles WHERE user_id = ?", existing.id), 2);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Granted unit role (roster import)'"), 1, "the repeated unit role is granted and audited once");
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Imported account roster'"), 1);

  // Running the same import again changes nothing.
  const again = importRoster(admin, [[...HEAD], ["roster.new3", "New Three", "new3@example.mil", "2222222222", "", "Roster Test Mission App:ISSO", "Roster Test HQ:VIEW"]], false);
  assert.match(again, /0 account\(s\) created, 0 updated, 0 system role\(s\) and 0 unit role\(s\) granted, 1 unchanged/);
});

test("a DoD ID already bound to another account is refused", () => {
  assert.throws(() => importRoster(admin, [[...HEAD], ["roster.thief", "", "", "2222222222", "", "", ""]], false), /DoD ID 2222222222 already belongs to roster.new3/);
  assert.equal(userId("roster.thief"), undefined);
});

test("an exported roster imports back with nothing to change", () => {
  const text = exportRoster();
  assert.match(text, /^Username,Name,Email,DoD ID \(EDIPI\),UPN,System roles,Unit roles\r\n/);
  assert.match(text, /roster\.new3,New Three,new3@example\.mil,2222222222,,Roster Test Mission App:ISSO,Roster Test HQ:VIEW/);
  const rows = csvRows(text);
  const msg = importRoster(admin, rows, true);
  assert.match(msg, new RegExp(`0 account\\(s\\) to create, 0 to update, 0 system role\\(s\\) and 0 unit role\\(s\\) to grant, ${rows.length - 1} unchanged`));
  void sys2;
});
