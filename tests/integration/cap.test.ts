// CMMC Assessment Process milestones: saved from one form by staff or the assigned assessor, and overdue ones remind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import type { User } from "../../src/lib/auth.ts";
import { user, system, role } from "./fixtures.ts";

test("milestones save all or nothing, and an overdue one becomes a CMMC reminder", async () => {
  const { fwAssessment, fwReminderInput } = await import("../../src/lib/frameworks.ts");
  const { fwReminders } = await import("../../src/lib/frameworks-core.ts");
  const { saveMilestones, capView } = await import("../../src/lib/cap.ts");
  const { addAssessor } = await import("../../src/lib/c3pao.ts");
  const issm = user(), sys = system("TEST cap");
  role(issm, sys, "ISSM");
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, created_by) VALUES (?, 'cmmc-l2-c3pao', 'TEST CAP', ?)", sys, issm.id).lastInsertRowid);
  const a = fwAssessment(aid)!;
  const row = (key: string, x: Partial<{ planned_on: string; done_on: string; owner: string; note: string }>) => ({ key, planned_on: "", done_on: "", owner: "", note: "", ...x });

  assert.equal(saveMilestones(issm, a, [row("request", { done_on: "2026-01-05", owner: "ISSM" }), row("plan", { planned_on: "2026-02-01", owner: "TEST C3PAO" })]), 2);
  assert.throws(() => saveMilestones(issm, a, [row("kickoff", { planned_on: "2026-03-01" }), row("evidence", { done_on: "2999-01-01" })]), /Evidence examined.*future/);
  assert.equal(get("SELECT 1 AS x FROM fw_cap WHERE assessment_id = ? AND key = 'kickoff'", aid), undefined, "nothing saved when one row is wrong");
  assert.equal(saveMilestones(issm, a, [row("request", { done_on: "2026-01-05", owner: "ISSM" })]), 0, "unchanged");
  const ph = capView(a, "2026-12-10");
  assert.equal(ph[0].milestones.find((m) => m.key === "plan")?.state, "Overdue");

  const reminders = fwReminders(fwReminderInput(sys, "TEST cap")!, "2026-12-10");
  assert.ok(reminders.some((r) => /Assessment plan agreed was planned for 2026-02-01/.test(r.title) && r.urgency === "Overdue"), JSON.stringify(reminders.map((r) => r.title)));

  // The assigned assessor keeps the timeline too.
  addAssessor(issm, a, { username: "cap.assessor", display_name: "", email: "", external_org: "TEST C3PAO", password: "correct horse battery staple 7", until: "" });
  const ext = get<User>("SELECT * FROM users WHERE username = 'cap.assessor'")!;
  assert.equal(saveMilestones(ext, a, [row("plan", { planned_on: "2026-02-01", done_on: "2026-02-03", owner: "TEST C3PAO" })]), 1);
  assert.equal(fwReminderInput(sys, "TEST cap"), null, "no overdue milestone left, and nothing else to remind");
});
