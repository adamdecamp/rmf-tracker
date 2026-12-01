// Applying CNSSI 1253 by C/I/A to a system: its own confidentiality, integrity and availability decide the controls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

test("CNSSI 1253 by C/I/A: applied from the system's categorization; refused until it is categorized", async () => {
  const { applyBaseline } = await import("../../src/lib/systems.ts");
  for (const c of ["ac-1", "ac-2", "ac-2.1", "sc-10", "cp-2.1"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  const open = system("TEST cnssi uncategorized");
  assert.throws(() => applyBaseline(open, "cnssi-cia"), /Categorize the system first/);
  const sid = system("TEST cnssi cia");
  run("UPDATE systems SET conf = 'Moderate', integ = 'Low', avail = 'Low' WHERE id = ?", sid);
  applyBaseline(sid, "cnssi-cia");
  const got = all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? ORDER BY control_id", sid).map((r) => r.control_id);
  assert.ok(got.includes("ac-2.1"), "Moderate confidentiality selects AC-2(1)");
  assert.ok(got.includes("ac-1") && got.includes("ac-2"));
  assert.ok(!got.includes("cp-2.1"), "a contingency enhancement isn't needed at Low availability");
  const low = system("TEST cnssi low");
  applyBaseline(low, "cnssi-low");
  assert.ok(!all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", low).some((r) => r.control_id === "ac-2.1"));
});

test("baseline check: raising a level leaves controls missing until the baseline is re-applied; lowering one leaves extras for review", async () => {
  const { applyBaseline, baselineCheck } = await import("../../src/lib/systems.ts");
  for (const c of ["ac-1", "ac-2", "ac-2.1", "sc-10", "cp-2.1"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  const sid = system("TEST cnssi drift");
  assert.equal(baselineCheck(sid), null, "no baseline yet");
  run("UPDATE systems SET conf = 'Low', integ = 'Low', avail = 'Low' WHERE id = ?", sid);
  applyBaseline(sid, "cnssi-cia");
  assert.deepEqual(baselineCheck(sid)!.missing, []);
  run("UPDATE systems SET conf = 'Moderate' WHERE id = ?", sid);
  const up = baselineCheck(sid)!;
  assert.ok(up.missing.some((x) => x.id === "ac-2.1" && x.label === "AC-2.1"), "Moderate confidentiality now needs AC-2(1)");
  applyBaseline(sid, "cnssi-cia");
  assert.deepEqual(baselineCheck(sid)!.missing, []);
  run("UPDATE systems SET conf = 'Low' WHERE id = ?", sid);
  const down = baselineCheck(sid)!;
  assert.ok(down.extra.some((x) => x.id === "ac-2.1"), "still on the system, offered for review");
  assert.ok(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", sid).some((r) => r.control_id === "ac-2.1"), "never removed automatically");
  run("UPDATE systems SET conf = NULL WHERE id = ?", sid);
  assert.match(baselineCheck(sid)!.error ?? "", /Categorize the system first/);
});
