// Incident response tests and exercises (IR-3): recorded on the system, counted on its IR-3 recurring review, gaps onto the POA&M.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const base = { kind: "Tabletop exercise", scenario: "TEST ransomware on file servers", participants: "ISSM, SOC", coordinated: true, findings: "", artifact_id: null, makePoam: false };

test("an exercise counts on the IR-3 review and its gaps can go on the POA&M", async () => {
  const { recordExercise, exercisesFor } = await import("../../src/lib/ir-exercise.ts");
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('ir-3', 'rev5', 'ir', 'IR-3', 'Incident Response Testing', 'ir-03')");
  const sid = system("TEST ir exercise");
  const issm = user({ name: "ir-issm" }), nobody = user({ name: "ir-none" });
  role(issm, sid, "ISSM");
  // The review as the template creates it: the bare control id.
  const rid = Number(run("INSERT INTO recurring_reviews(system_id, template_key, title, control_id, months, owner_role) VALUES (?, 'ir-3', 'Incident response test or exercise', 'ir-3', 12, 'ISSM')", sid).lastInsertRowid);

  assert.throws(() => recordExercise(nobody, sid, { ...base, exercise_date: day(-3), result: "Effective" }), /system role/);
  assert.throws(() => recordExercise(issm, sid, { ...base, exercise_date: day(1), result: "Effective" }), /future/);

  const a = recordExercise(issm, sid, { ...base, exercise_date: day(-200), result: "Effective" });
  assert.deepEqual([a.poam, a.counted], [null, true]);
  const b = recordExercise(issm, sid, { ...base, exercise_date: day(-10), result: "Not effective", findings: "No after-hours contact for the CSSP", makePoam: true });
  assert.ok(b.poam);
  const item = get<{ control_id: string; severity: string; source: string; scheduled_completion: string; description: string }>("SELECT * FROM poam_items WHERE id = ?", b.poam)!;
  assert.deepEqual([item.control_id, item.severity, item.source], ["ir-3", "High", "Incident Response Exercise"]);
  assert.match(item.description, /after-hours contact/);
  assert.ok(item.scheduled_completion > day(0));

  // The review is done as of the latest exercise; an older one recorded later doesn't move it back.
  recordExercise(issm, sid, { ...base, exercise_date: day(-300), result: "Effective" });
  assert.equal(get<{ last_done: string }>("SELECT last_done FROM recurring_reviews WHERE id = ?", rid)!.last_done, day(-10));
  const evs = get<{ n: number; withFindings: number }>("SELECT COUNT(*) AS n, SUM(outcome = 'Completed with findings') AS withFindings FROM review_events WHERE review_id = ?", rid)!;
  assert.deepEqual([evs.n, evs.withFindings], [3, 1]);

  const list = exercisesFor(sid);
  assert.deepEqual(list.map((x) => x.exercise_date), [day(-10), day(-200), day(-300)], "newest first");
  assert.equal(list[0].coordinated, 1);
  assert.equal(list[0].poam_id, b.poam);

  // Without an IR-3 review it is still recorded, just not counted; another system's artifact isn't linked.
  const other = system("TEST ir exercise other");
  role(issm, other, "ISSM");
  const art = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST AAR', 'Other', 'a.pdf', 'a', 'application/pdf', 1, 'x')", sid).lastInsertRowid);
  const c = recordExercise(issm, other, { ...base, exercise_date: day(-1), result: "Effective", artifact_id: art });
  assert.equal(c.counted, false);
  assert.equal(exercisesFor(other)[0].artifact_id, null);
});

test("ConMon activity counts the month's exercises with the incidents module on", async () => {
  const { recordExercise } = await import("../../src/lib/ir-exercise.ts");
  const { activity } = await import("../../src/lib/conmon.ts");
  const sid = system("TEST ir activity");
  const issm = user({ name: "ir-act" });
  role(issm, sid, "ISSM");
  recordExercise(issm, sid, { ...base, exercise_date: day(-1), result: "Effective" });
  const month = day(-1).slice(0, 7);
  assert.equal(activity(sid, month, new Set(["incidents"])).irExercises, 1);
  assert.equal(activity(sid, month, new Set()).irExercises, undefined);
});
