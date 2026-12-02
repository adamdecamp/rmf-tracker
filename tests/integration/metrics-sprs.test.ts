// Security metrics: SP 800-171 scores (out of 110) from the latest completed assessment of each required framework.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("a completed SP 800-171 Rev 2 assessment carries its score into the standings and the metrics", async () => {
  const { reqs, doneFor, setRequired } = await import("../../src/lib/frameworks.ts");
  const { fwFacts } = await import("../../src/lib/metrics.ts");
  const admin = user({ admin: true }), sys = system("TEST sprs system");
  const rq = reqs("r2");
  assert.ok(rq.length >= 110, "the SP 800-171 Rev 2 requirements are loaded");
  const five = rq.find((r) => r.points === 5 && !r.ssp)!, one = rq.find((r) => r.points === 1 && !r.ssp)!;
  setRequired(admin, sys, "nist-171r2", "TEST contract with DFARS 252.204-7012");
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, status, assessed_on, created_by) VALUES (?, 'nist-171r2', 'TEST self-assessment', 'Completed', '2026-11-15', ?)", sys, admin.id).lastInsertRowid);
  for (const r of rq) run("INSERT INTO fw_results(assessment_id, req_id, result) VALUES (?,?,?)", aid, r.id, r.id === five.id || r.id === one.id ? "NOT MET" : "MET");
  const d = doneFor(sys).find((x) => x.id === aid)!;
  assert.equal(d.max, 110);
  assert.equal(d.score, 104, "110 less 5 and 1");
  const f = fwFacts(sys, "2026-12-01");
  assert.deepEqual(f.scores110, [104]);
  assert.equal(f.reqTotal, rq.length);
  assert.equal(f.reqMet, rq.length - 2);
});
