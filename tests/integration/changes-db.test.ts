// Change control (CM-3, CM-4): request, impact analysis, decision with separation of duties, implementation queuing the
// affected controls for reassessment, verification; and an emergency change implemented before its analysis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { createChange, analyzeChange, decideChange, implementChange, verifyChange, changeById, changesWaitingOn } from "../../src/lib/changes.ts";
import { system, user, role } from "./fixtures.ts";

const seed = (sid: number, ids: string[]) => {
  for (const c of ids) {
    run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
    run("INSERT INTO system_controls(system_id, control_id) VALUES (?, ?)", sid, c);
  }
};
const queued = (sid: number) => all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND reassess_change_id IS NOT NULL ORDER BY control_id", sid).map((r) => r.control_id);
const analysis = (controls: string, impact = "Moderate") => ({ security_impact: impact, analysis: "TEST impact analysis covering the firewall rule change.", affected_controls: controls, reauth_required: false });

test("a normal change: analysis, board decision by someone else, implementation queues reassessment, verification", () => {
  const sid = system("TEST change normal");
  seed(sid, ["cm-2", "sc-7"]);
  const isso = user({ name: "TEST change isso" }), issm = user({ name: "TEST change issm" }), viewer = user({ name: "TEST change viewer" });
  role(isso, sid, "ISSO"); role(issm, sid, "ISSM"); role(viewer, sid, "VIEW");
  assert.throws(() => createChange(viewer, sid, { title: "x", description: "", emergency: false }), /You need one of these roles/);
  const id = createChange(isso, sid, { title: "TEST open port 8443", description: "", emergency: false });
  assert.throws(() => implementChange(isso, sid, "rev5", id), /Only an approved change/);
  assert.throws(() => analyzeChange(isso, sid, id, { ...analysis("cm-2"), analysis: "short" }), /Write the security impact analysis/);
  analyzeChange(isso, sid, id, analysis("CM-2, SC-7; AC-99"));
  assert.ok(changesWaitingOn(issm).some((c) => c.id === id));
  assert.throws(() => decideChange(isso, sid, id, true, ""), /ISSM or system owner decides/);
  assert.throws(() => decideChange(issm, sid, id, false, " "), /reason for rejecting/);
  decideChange(issm, sid, id, true, "");
  assert.throws(() => analyzeChange(isso, sid, id, analysis("cm-2")), /before the change is decided/);
  assert.equal(implementChange(isso, sid, "rev5", id), 2, "only the selected controls are queued");
  assert.deepEqual(queued(sid), ["cm-2", "sc-7"]);
  verifyChange(issm, sid, id, "Checked");
  assert.equal(changeById(sid, id)!.status, "Verified");
  assert.throws(() => verifyChange(issm, sid, id, ""), /Only an implemented change/);
});

test("an emergency change implemented before its analysis still queues the controls the analysis names", () => {
  const sid = system("TEST change emergency");
  seed(sid, ["ac-2", "au-6"]);
  const isso = user({ name: "TEST emer isso" }), issm = user({ name: "TEST emer issm" });
  role(isso, sid, "ISSO"); role(issm, sid, "ISSM");
  const id = createChange(isso, sid, { title: "TEST emergency patch", description: "", emergency: true });
  assert.equal(implementChange(isso, sid, "rev5", id), 0, "nothing named yet");
  assert.throws(() => verifyChange(issm, sid, id, ""), /needs approval after the fact/);
  analyzeChange(isso, sid, id, analysis("AC-2, AU-6"));
  assert.equal(changeById(sid, id)!.status, "Implemented");
  assert.deepEqual(queued(sid), ["ac-2", "au-6"]);
  decideChange(issm, sid, id, true, "Approved after the fact");
  assert.equal(changeById(sid, id)!.status, "Implemented");
  verifyChange(issm, sid, id, "");
  assert.ok(get("SELECT 1 AS x FROM audit_log WHERE action = 'Analyzed change (CM-4)' AND system_id = ? AND details LIKE '%reassessment_queued%'", sid));
});
