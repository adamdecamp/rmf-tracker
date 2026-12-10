// A POA&M item can only be closed through its own system: a closure request names the item's system, and validating
// one never changes an item on another system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { requestClosure, decideClosure } from "../../src/lib/sod.ts";
import { count, role, system, user } from "./fixtures.ts";

const item = (sys: number, severity = "High") =>
  Number(run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST weakness', ?, 'Open')", sys, severity).lastInsertRowid);
const status = (id: number) => get<{ status: string }>("SELECT status FROM poam_items WHERE id = ?", id)!.status;

test("a closure request for an item on another system is refused", () => {
  const a = system("TEST closure A"), b = system("TEST closure B");
  const isso = user({ name: "isso" }); role(isso, a, "ISSO");
  const theirs = item(b);
  assert.throws(() => requestClosure(isso, { id: theirs, system_id: a, severity: "High" }, "Completed", "Fixed"), /POA&M item not found/);
  assert.equal(count("SELECT 1 FROM poam_closures WHERE poam_id = ?", theirs), 0);

  const mine = item(a);
  const rid = requestClosure(isso, { id: mine, system_id: a, severity: "High" }, "Completed", "Patched; scan attached");
  const issm = user({ name: "issm" }); role(issm, a, "ISSM");
  decideClosure(issm, rid, "approve", "");
  assert.equal(status(mine), "Completed");
});

test("validating a request recorded under the wrong system leaves the other system's item alone", () => {
  const a = system("TEST closure forged A"), b = system("TEST closure forged B");
  const isso = user({ name: "isso" }), issm = user({ name: "issm" });
  role(isso, a, "ISSO"); role(issm, a, "ISSM");
  const theirs = item(b);
  // A request row that names system A for system B's item (as an older build could record).
  const rid = Number(run("INSERT INTO poam_closures(poam_id, system_id, to_status, justification, requested_by) VALUES (?,?,?,?,?)", theirs, a, "Completed", "Fixed", isso.id).lastInsertRowid);
  decideClosure(issm, rid, "approve", "");
  assert.equal(status(theirs), "Open", "system B's item is not closed by system A's ISSM");
});
