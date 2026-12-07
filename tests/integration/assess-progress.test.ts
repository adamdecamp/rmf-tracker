// Assessment progress through the system picture, ConMon posture, reminders and the portfolio row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("assessments past their end date, not started, or completed with gaps", async () => {
  const { assessProgressPicture } = await import("../../src/lib/assess-progress.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { portfolioRows } = await import("../../src/lib/portfolio.ts");
  const admin = user({ admin: true });
  const sid = system("TEST assessment progress");
  const plan = (name: string, status: string, start: string | null, end: string | null, ids: string[]) =>
    Number(run("INSERT INTO assessments(system_id, name, status, start_date, end_date, control_ids) VALUES (?, ?, ?, ?, ?, ?)", sid, name, status, start, end, JSON.stringify(ids)).lastInsertRowid);
  const late = plan("TEST late", "In Progress", "2020-01-01", "2020-02-01", ["ac-1", "ac-2", "ac-3"]);
  plan("TEST not started", "Planned", "2020-01-01", "2099-01-01", ["ac-1"]);
  const gaps = plan("TEST gaps", "Complete", "2020-01-01", "2020-02-01", ["ac-1", "ac-2"]);
  const fine = plan("TEST fine", "Complete", "2020-01-01", "2020-02-01", ["ac-1"]);
  plan("TEST future", "Planned", "2099-01-01", "2099-02-01", ["ac-1"]);
  const res = (a: number, c: string, objective = "") => run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result) VALUES (?, ?, ?, 'Satisfied')", a, c, objective);
  res(late, "ac-1"); res(late, "ac-2", "ac-2_obj.a"); // an objective result alone doesn't assess the control
  res(gaps, "ac-1"); res(gaps, "ac-9");                // a result outside the scope doesn't fill it
  res(fine, "ac-1");

  const p = assessProgressPicture(sid);
  assert.deepEqual(p.map((x) => [x.name, x.state, x.left]), [["TEST late", "Past end date", 2], ["TEST not started", "Not started", 1], ["TEST gaps", "Completed with gaps", 1]]);
  assert.equal(posture(sid).assessLate, 3);
  const rem = gatherReminders().find((r) => r.system_id === sid && r.kind === "Assessment" && r.path === `/systems/${sid}/assess`)!;
  assert.equal(rem.urgency, "Overdue");
  assert.match(rem.title, /^"TEST late" is still open after its end date \(2020-02-01\)/);
  assert.equal(portfolioRows(admin).find((r) => r.id === sid)!.rmf!.assessLate, 3);
});
