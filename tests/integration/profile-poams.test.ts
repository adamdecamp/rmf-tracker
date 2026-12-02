import { test } from "node:test";
import assert from "node:assert/strict";
import { all, run } from "../../src/lib/db.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, assignRequirements, raiseProfilePoams, linkedPoams } from "../../src/lib/profile-assess.ts";
import { user, system, role } from "./fixtures.ts";

const blank = { implementation: "Partially implemented", evidence: "Collected", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "Open", justification: "" };

test("shortfalls raise linked POA&M items once each, on the system, by the right roles; closed items can be raised again", () => {
  const admin = user({ admin: true }), issm = user(), viewer = user();
  const sys = system("TEST profile POA&M");
  role(issm, sys, "ISSM"); role(viewer, sys, "VIEW");
  const p = importProfile(admin, { family: "test-ppoam", title: "TEST PPOAM", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST one,TEST\nR2,TEST two,TEST\nR3,TEST three,TEST\n") });
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  saveResult(issm, a.id, "R1", { ...blank, result: "Not satisfied", note: "TEST missing" });
  saveResult(issm, a.id, "R2", { ...blank, result: "Partially satisfied", note: "TEST part" });
  saveResult(issm, a.id, "R3", { ...blank, result: "Satisfied", note: "" });
  const due = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  assignRequirements(issm, a.id, ["R1"], issm.id, due);
  assert.throws(() => raiseProfilePoams(viewer, a.id), /Only an administrator, or the system's ISSM, ISSO or SCA/);
  assert.deepEqual(raiseProfilePoams(issm, a.id), { made: 2, live: 0 });
  const items = all<{ id: number; system_id: number; weakness: string; severity: string; scheduled_completion: string | null; owner_id: number | null; source: string }>("SELECT * FROM poam_items WHERE source = 'Framework profile assessment' AND system_id = ? ORDER BY id", sys);
  assert.deepEqual(items.map((i) => [i.weakness, i.severity, i.scheduled_completion, i.owner_id]), [["TEST PPOAM 1 R1: TEST one", "Moderate", due, issm.id], ["TEST PPOAM 1 R2: TEST two", "Low", null, null]]);
  assert.equal(linkedPoams(a.id).get("R1")!.poam_id, items[0].id);
  assert.deepEqual(raiseProfilePoams(issm, a.id), { made: 0, live: 2 }, "no duplicates while items are open");
  run("UPDATE poam_items SET status = 'Completed' WHERE id = ?", items[1].id);
  assert.deepEqual(raiseProfilePoams(issm, a.id), { made: 1, live: 1 }, "a shortfall whose item was completed gets a new one");
  const org = createAssessment(admin, { profile_id: p.id, system_id: null, name: "TEST org", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  assert.throws(() => raiseProfilePoams(admin, org.id), /organization assessment/);
});
