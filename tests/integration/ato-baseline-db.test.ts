// Changes since authorization against the database: a baseline taken for a decision, today's records compared with it,
// a baseline recorded late, and a spillage cleanup of one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { takeBaseline, compare, recordBaselineNow, readState, baselinesFor } from "../../src/lib/ato-baseline.ts";
import { role, system, user } from "./fixtures.ts";

function decide(sys: number, decision = "ATO", date = "2026-06-01") {
  return Number(run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date, termination_date) VALUES (?,?,?,?,?)", sys, decision, "Moderate", date, decision === "DATO" ? null : "2029-06-01").lastInsertRowid);
}
function control() {
  if (!get("SELECT 1 FROM controls WHERE id = 'zx-1'")) {
    if (!get("SELECT 1 FROM control_families WHERE id = 'zx'")) run("INSERT INTO control_families(id, title, sort) VALUES ('zx', 'TEST family', 999)");
    run("INSERT INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('zx-1', 'rev5', 'zx', 'ZX-1', 'TEST control', 'zx-01')");
  }
  return "zx-1";
}

test("a decision's baseline lists what changed since, and nothing when nothing did", async () => {
  const sys = system("TEST baseline");
  const ctl = control();
  run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement) VALUES (?,?,?,?)", sys, ctl, "Implemented", "Done this way.");
  run("INSERT INTO components(system_id, name, kind) VALUES (?,?,?)", sys, "web01", "Hardware");
  run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?,?,?,?)", sys, "Open then", "Moderate", "Open");
  run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?,?,?,?)", sys, "Closed before", "Low", "Completed");
  const aid = decide(sys);
  const taken = await takeBaseline(sys, aid, null);
  assert.match(taken.sha256, /^[0-9a-f]{64}$/);
  const first = (await compare(sys))!;
  assert.deepEqual(first.changes, []);
  assert.deepEqual(first.base!.poam.map((p) => p.weakness), ["Open then"], "only items open at the decision are kept");

  run("UPDATE systems SET boundary = 'Now includes a cloud tenant.' WHERE id = ?", sys);
  run("UPDATE system_controls SET impl_status = 'Planned' WHERE system_id = ? AND control_id = ?", sys, ctl);
  run("UPDATE poam_items SET status = 'Completed' WHERE system_id = ? AND weakness = 'Open then'", sys);
  run("INSERT INTO interconnections(system_id, name) VALUES (?,?)", sys, "New link");
  const after = (await compare(sys))!;
  const keys = after.changes.map((c) => `${c.area}:${c.kind}:${c.review ?? ""}`).sort();
  assert.deepEqual(keys, [
    "controls:changed:A control no longer implemented",
    "interconnections:added:A new connection to another system",
    "poam:changed:",
    "system:changed:A changed authorization boundary",
  ]);
  await assert.rejects(takeBaseline(sys, aid, null), /UNIQUE/, "one baseline per decision");
});

test("a baseline recorded late: who may, when, and that it is marked", async () => {
  const sys = system("TEST late baseline");
  const ao = user({ name: "ao" }), isso = user({ name: "isso" });
  role(ao, sys, "AO"); role(isso, sys, "ISSO");
  await assert.rejects(recordBaselineNow(ao, sys), /no authorization decision/);
  decide(sys, "ATO", "2025-01-01");
  await assert.rejects(recordBaselineNow(isso, sys), /Only the AO, AODR or ISSM/);
  await recordBaselineNow(ao, sys);
  const [row] = await baselinesFor(sys);
  assert.equal(row.recorded_late, 1);
  await assert.rejects(recordBaselineNow(ao, sys), /already has a baseline/);
  decide(sys, "DATO", "2026-01-01");
  await assert.rejects(recordBaselineNow(ao, sys), /denial/);
  assert.equal((await compare(sys))!.row.decision, "ATO", "a denial is not what changes are measured from");
});

test("a baseline removed in a spillage cleanup is reported, not compared", async () => {
  const sys = system("TEST spilled baseline");
  const aid = decide(sys);
  await takeBaseline(sys, aid, null);
  run("UPDATE ato_baselines SET data = ? WHERE authorization_id = ?", "{\"removed\":\"spillage cleanup\"}", aid);
  const c = (await compare(sys))!;
  assert.equal(c.base, null);
  assert.deepEqual(c.changes, []);
});

test("today's records read for a missing system are null", async () => {
  assert.equal(await readState(999999), null);
});
