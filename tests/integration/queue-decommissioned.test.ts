import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { myQueue } from "../../src/lib/systems.ts";
import { closuresWaitingOn } from "../../src/lib/sod.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, assessmentsToReview } from "../../src/lib/profile-assess.ts";
import { user, system, role } from "./fixtures.ts";

test("a decommissioned system's open reviews, closure requests and assessment reviews leave the approvals queues", () => {
  const issm = user(), isso = user(), admin = user({ admin: true });
  const live = system("TEST live queue system"), gone = system("TEST gone queue system");
  for (const s of [live, gone]) { role(issm, s, "ISSM"); role(isso, s, "ISSO"); }
  for (const s of [live, gone]) {
    run("INSERT INTO workflows(system_id, kind, submitted_by) VALUES (?, 'categorization', ?)", s, isso.id);
    const p = Number(run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST weakness', 'High', 'Open')", s).lastInsertRowid);
    run("INSERT INTO poam_closures(poam_id, system_id, to_status, justification, requested_by) VALUES (?,?,?,?,?)", p, s, "Completed", "TEST fixed", isso.id);
  }
  const prof = importProfile(admin, { family: "test-queue", title: "TEST queue", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" }, { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST one,TEST\n") });
  for (const s of [live, gone]) {
    const a = createAssessment(issm, { profile_id: prof.id, system_id: s, name: "TEST", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
    run("UPDATE profile_assessments SET status = 'In review', submitted_by = ?, submitted_at = datetime('now') WHERE id = ?", isso.id, a.id);
  }
  const systemsIn = (rows: { system_id: number }[]) => [...new Set(rows.map((r) => r.system_id))].sort();
  assert.deepEqual(systemsIn(closuresWaitingOn(issm)), [live, gone].sort());
  assert.ok(systemsIn(myQueue(admin.id, true)).includes(gone));
  assert.deepEqual(systemsIn(assessmentsToReview(issm) as { system_id: number }[]), [live, gone].sort());
  run("UPDATE systems SET disposed_at = datetime('now'), lifecycle = 'Disposed', ato_status = 'Decommissioned' WHERE id = ?", gone);
  assert.deepEqual(systemsIn(closuresWaitingOn(issm)), [live]);
  assert.ok(!systemsIn(myQueue(admin.id, true)).includes(gone));
  assert.ok(!systemsIn(myQueue(issm.id, false)).includes(gone));
  assert.deepEqual(systemsIn(assessmentsToReview(issm) as { system_id: number }[]), [live]);
});
