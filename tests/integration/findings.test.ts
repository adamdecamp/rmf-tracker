// Findings off the POA&M and regressions, through the picture, readiness, ConMon posture and the reminder digest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

test("Other Than Satisfied controls need an open POA&M item; regressions come from assessment results", async () => {
  const { findingPicture, findingCounts } = await import("../../src/lib/findings.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { facts, checks } = await import("../../src/lib/readiness.ts");
  const sid = system("TEST findings"), ccp = system("TEST findings CCP");
  const ids = ["ca-7", "cm-6", "ra-5", "si-2", "si-4"];
  ids.forEach((c, i) => run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), `zz-fin-${i}`));
  const ctl = (c: string, assess: string, type = "System-Specific") => run("INSERT INTO system_controls(system_id, control_id, control_type, inherited_from, impl_status, assess_status) VALUES (?, ?, ?, ?, 'Implemented', ?)", sid, c, type, type === "Common" ? ccp : null, assess);
  ctl("ca-7", "Satisfied"); ctl("cm-6", "Other Than Satisfied"); ctl("ra-5", "Other Than Satisfied"); ctl("si-2", "Other Than Satisfied"); ctl("si-4", "Other Than Satisfied", "Common");
  const poam = (c: string, status: string) => run("INSERT INTO poam_items(system_id, control_id, weakness, status) VALUES (?, ?, 'TEST weakness', ?)", sid, c, status);
  poam("cm-6", "Ongoing"); poam("ra-5", "Completed");
  const a1 = Number(run("INSERT INTO assessments(system_id, name, status) VALUES (?, 'TEST 2025', 'Complete')", sid).lastInsertRowid);
  const a2 = Number(run("INSERT INTO assessments(system_id, name, status) VALUES (?, 'TEST 2026', 'Complete')", sid).lastInsertRowid);
  const result = (a: number, c: string, r: string, at: string) => run("INSERT INTO assessment_results(assessment_id, control_id, result, assessed_at) VALUES (?, ?, ?, ?)", a, c, r, at);
  result(a1, "si-2", "Satisfied", "2025-03-01 10:00:00"); result(a2, "si-2", "Other Than Satisfied", "2026-03-01 10:00:00");
  result(a1, "ca-7", "Other Than Satisfied", "2025-03-01 10:00:00"); result(a2, "ca-7", "Satisfied", "2026-03-01 10:00:00");

  const f = findingPicture(sid);
  assert.equal(f.ots, 3, "the inherited control is the provider's finding, not this system's");
  assert.deepEqual(f.untracked.map((x) => [x.label, x.state]), [["RA-5", "POA&M closed"], ["SI-2", "No POA&M"]]);
  assert.deepEqual(f.regressed.map((x) => [x.label, x.was, x.now, x.assessment]), [["SI-2", "2025-03-01", "2026-03-01", "TEST 2026"]]);
  assert.deepEqual(findingCounts(sid), { untracked: 2, regressed: 1 }, "the SQL count agrees with the picture");
  const p = posture(sid);
  assert.deepEqual([p.otsUntracked, p.regressions], [2, 1]);
  const c = new Map(checks(facts(sid)).map((x) => [x.id, x])).get("poam-coverage")!;
  assert.equal(c.status, "fail");
  assert.match(c.detail, /^2 control\(s\) assessed Other Than Satisfied have no open or risk-accepted POA&M item: RA-5 \(item closed\), SI-2/);
  const rem = gatherReminders().find((r) => r.system_id === sid && r.path.endsWith("controls?finding=untracked"))!;
  assert.match(rem.title, /^1 control assessed Other Than Satisfied has no POA&M item \(SI-2\); 1 control is still Other Than Satisfied with its POA&M item closed \(RA-5\)/);
  poam("si-2", "Open"); poam("ra-5", "Risk Accepted");
  assert.equal(findingPicture(sid).untracked.length, 0);
  assert.equal(findingCounts(sid).untracked, 0);
  assert.equal(new Map(checks(facts(sid)).map((x) => [x.id, x])).get("poam-coverage")!.status, "pass");
});
