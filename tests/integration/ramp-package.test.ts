// RAMP's statements about itself, offered through the copy page and marked "ramp" when copied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { copyPreview, copyStatements, sourceNamer, pickValue } from "../../src/lib/statement-copy.ts";
import { deployment, rampStatements } from "../../src/lib/ramp-package.ts";
import { system, user, role } from "./fixtures.ts";

for (const [i, n] of ["ac-11", "ac-12", "au-9"].entries()) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", n, n.slice(0, 2), n.toUpperCase(), `ramp-${i}`);

test("the installation's settings shape the statements", () => {
  setSetting("session_idle_minutes", "12");
  const d = deployment();
  assert.equal(d.idleMinutes, 12);
  assert.match(rampStatements(d).find((s) => s.control_id === "ac-11")!.statement, /12 minutes/);
});

test("statements copy into the system that is RAMP, marked as RAMP's", () => {
  const u = user({ name: "ramp-isso" });
  const sys = system("TEST RAMP");
  for (const c of ["ac-11", "ac-12", "au-9"]) run("INSERT INTO system_controls(system_id, control_id, impl_statement) VALUES (?, ?, '')", sys, c);
  role(u, sys, "ISSO");
  const pv = copyPreview(u, sys, { kind: "ramp" });
  assert.equal(pv.problem, null);
  if (pv.problem !== null) return;
  const rows = pv.rows.filter((r) => r.action === "fill");
  assert.deepEqual(rows.map((r) => r.control_id).sort(), ["ac-11", "ac-12", "au-9"]);
  const fill = rows.map(pickValue);
  const { plan } = copyStatements(u, sys, { kind: "ramp" }, fill, [], { role: true, params: true });
  assert.equal(plan.apply.length, 3, JSON.stringify(plan.skipped));
  const row = get<{ impl_statement: string; responsible_role: string; copied_from: string }>("SELECT impl_statement, responsible_role, copied_from FROM system_controls WHERE system_id = ? AND control_id = 'ac-11'", sys)!;
  assert.match(row.impl_statement, /12 minutes/);
  assert.equal(row.copied_from, "ramp");
  assert.equal(row.responsible_role, "RAMP administrator");
  return sourceNamer(u).then((name) => assert.equal(name("ramp"), "RAMP's statements about itself"));
});
