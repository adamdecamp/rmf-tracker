import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { myQueue } from "../../src/lib/systems.ts";
import { user, system, role } from "./fixtures.ts";

test("a review isn't waiting on the person who submitted it or approved an earlier stage (AC-5)", () => {
  const both = user(), issm = user(), ao = user();
  const s = system("TEST separation queue system");
  role(both, s, "ISSM"); role(both, s, "AO"); role(issm, s, "ISSM"); role(ao, s, "AO");
  const w = Number(run("INSERT INTO workflows(system_id, kind, submitted_by) VALUES (?, 'categorization', ?)", s, both.id).lastInsertRowid);
  const has = (u: { id: number }) => myQueue(u.id, false).some((x) => x.id === w);
  assert.equal(has(both), false, "the submitter holds the ISSM role but can't act on their own submission");
  assert.equal(has(issm), true);
  // The ISSM approves stage 1; the AO stage is next.
  run("INSERT INTO workflow_events(workflow_id, stage, role, action, user_id) VALUES (?, 0, 'ISSM', 'Approved', ?)", w, issm.id);
  run("UPDATE workflows SET stage = 1, submitted_by = ? WHERE id = ?", ao.id, w);
  assert.equal(has(issm), false, "no longer the ISSM's stage");
  assert.equal(has(both), true, "a different person holding the AO role can act");
  assert.equal(has(ao), false, "the AO submitted it this time");
});
