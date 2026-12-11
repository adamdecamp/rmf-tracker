// My work lists what a person owns "on systems they can still see". Someone removed from a system keeps the owner
// mark on its records until they are reassigned, but no longer sees those records, certificates, facilities and ATO
// conditions included.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { myWork } from "../../src/lib/assign.ts";
import { ownedConditions } from "../../src/lib/ato-conditions.ts";
import { user, system, role } from "./fixtures.ts";

test("certificates, facilities and ATO conditions on a system the owner can no longer see drop out of My work", () => {
  const kept = system("My Work Kept System"), left = system("My Work Left System");
  const u = user();
  role(u, kept, "ISSO");
  const add = (sid: number, tag: string) => {
    run("INSERT INTO certificates(system_id, name, status, not_after, owner_id) VALUES (?, ?, 'In use', date('now', '-1 day'), ?)", sid, `${tag} cert`, u.id);
    run("INSERT INTO facilities(system_id, name, status, approved_level, review_due, owner_id) VALUES (?, ?, 'In use', 'Secret', date('now', '-1 day'), ?)", sid, `${tag} room`, u.id);
    run("INSERT INTO ato_conditions(system_id, text, status, owner_id) VALUES (?, ?, 'Open', ?)", sid, `${tag} condition`, u.id);
  };
  add(kept, "Kept"); add(left, "Left");

  const w = myWork(u);
  assert.deepEqual(w.certs.map((x) => x.c.name), ["Kept cert"]);
  assert.deepEqual(w.facs.map((x) => x.f.name), ["Kept room"]);
  assert.deepEqual(ownedConditions(u).map((c) => c.text), ["Kept condition"]);

  // An administrator sees every system, so nothing is hidden.
  run("UPDATE users SET is_admin = 1 WHERE id = ?", u.id);
  const admin = { ...u, is_admin: 1 };
  assert.equal(myWork(admin).certs.length, 2);
  assert.equal(ownedConditions(admin).length, 2);
});
