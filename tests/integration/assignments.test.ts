import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, assignRequirements, myRequirements, saveResult, resultsOf, completeAssessment, submitAssessment } from "../../src/lib/profile-assess.ts";
import { gatherReminders } from "../../src/lib/reminders.ts";
import { user, system, role } from "./fixtures.ts";

test("requirement owners: assigned by whoever records results, owners need a role on the system, shown on My work, reminded when due", () => {
  const admin = user({ admin: true }), issm = user(), isso = user(), outsider = user();
  const sys = system("TEST assignment system");
  role(issm, sys, "ISSM"); role(isso, sys, "ISSO");
  const csv = Buffer.from("ID,Title,Text\nR1,TEST one,TEST\nR2,TEST two,TEST\nR3,TEST three,TEST\n");
  const p = importProfile(admin, { family: "test-assign", title: "TEST assign", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" }, { name: "p.csv", data: csv });
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  assert.equal(assignRequirements(issm, a.id, ["R1", "R2"], isso.id, soon), 2);
  assert.throws(() => assignRequirements(issm, a.id, ["R3"], outsider.id, ""), /role on the system/);
  assert.throws(() => assignRequirements(isso, a.id, ["R3"], isso.id, ""), /Only an administrator, or the system's ISSM or SCA/);
  assert.throws(() => assignRequirements(issm, a.id, ["R9"], isso.id, ""), /None of those requirements/);
  const mine = myRequirements(isso);
  assert.deepEqual(mine.map((r) => [r.req_ref, r.state]), [["R1", "Due soon"], ["R2", "Due soon"]]);
  assert.ok(gatherReminders().some((x) => x.kind === "Assessment" && x.users?.[0] === isso.id && /requirement R1/.test(x.title)));
  // Recording a result makes it done; it drops out of reminders.
  saveResult(issm, a.id, "R1", { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" });
  assert.equal(myRequirements(isso).find((r) => r.req_ref === "R1")!.state, "Done");
  assert.ok(!gatherReminders().some((x) => x.kind === "Assessment" && /requirement R1/.test(x.title)));
  // Late is late; clearing the owner removes the assignment.
  run("UPDATE profile_results SET due_date = '2020-01-01' WHERE assessment_id = ? AND req_ref = 'R2'", a.id);
  assert.equal(myRequirements(isso).find((r) => r.req_ref === "R2")!.state, "Late");
  assignRequirements(issm, a.id, ["R2"], null, "");
  assert.equal(resultsOf(a.id).find((r) => r.req_ref === "R2")!.owner_id, null);
  // A completed assessment leaves My work.
  submitAssessment(issm, a.id, ""); completeAssessment(admin, a.id);
  assert.equal(myRequirements(isso).length, 0);
});
