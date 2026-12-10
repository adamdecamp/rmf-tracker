// Account roster import and export against the database: a shared acronym is refused on import, and the export names
// such a system in full so the file imports back to the same system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

test("a roster names systems that share an acronym in full, and refuses the shared acronym", async () => {
  const { importRoster, exportRoster, HEAD } = await import("../../src/lib/roster.ts");
  const admin = user({ admin: true }), isso = user();
  const a = system("TEST Payroll Ledger"), b = system("TEST Payroll Gateway"), c = system("TEST Solo Service");
  run("UPDATE systems SET acronym = 'TPAY' WHERE id IN (?, ?)", a, b);
  run("UPDATE systems SET acronym = 'TSOLO' WHERE id = ?", c);
  role(isso, b, "ISSO"); role(isso, c, "ISSO");

  assert.throws(() => importRoster(admin, [[...HEAD], ["new.roster", "New Person", "", "", "", "TPAY:ISSO", ""]], true), /more than one system is named or abbreviated "TPAY"/);
  assert.equal(get("SELECT 1 FROM users WHERE username = 'new.roster'"), undefined);

  const csv = exportRoster();
  const line = csv.split(/\r?\n/).find((l) => l.startsWith(`${isso.username},`))!;
  assert.match(line, /TEST Payroll Gateway:ISSO/, "the shared acronym is written as the full name");
  assert.match(line, /TSOLO:ISSO/, "a unique acronym is kept");

  const msg = importRoster(admin, [[...HEAD], ["new.roster", "New Person", "", "", "", "TEST Payroll Gateway:VIEW; TSOLO:VIEW", ""]], false);
  assert.match(msg, /1 account\(s\) created/);
  const id = get<{ id: number }>("SELECT id FROM users WHERE username = 'new.roster'")!.id;
  assert.deepEqual([b, c].map((s) => !!get("SELECT 1 FROM system_roles WHERE system_id = ? AND user_id = ? AND role = 'VIEW'", s, id)), [true, true]);
  assert.equal(get("SELECT 1 FROM system_roles WHERE system_id = ? AND user_id = ?", a, id), undefined);
});
