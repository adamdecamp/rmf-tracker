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

test("a shortfall still open from another assessment of the system links that item instead of a duplicate", () => {
  const admin = user({ admin: true });
  const sys = system("TEST profile POA&M reuse"), other = system("TEST profile POA&M other");
  const prof = (edition: string) => importProfile(admin, { family: "test-ppoam-reuse", title: "TEST PREUSE", publisher: "TEST", edition, kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST one,TEST\nR2,TEST two,TEST\n") });
  const p1 = prof("1"), p2 = prof("2");
  const start = (profile_id: number, system_id: number, name: string) => createAssessment(admin, { profile_id, system_id, name, type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  const a = start(p1.id, sys, "TEST first");
  saveResult(admin, a.id, "R1", { ...blank, result: "Not satisfied", note: "TEST" });
  saveResult(admin, a.id, "R2", { ...blank, result: "Not satisfied", note: "TEST" });
  assert.deepEqual(raiseProfilePoams(admin, a.id), { made: 2, live: 0 });
  const first = linkedPoams(a.id);
  run("UPDATE poam_items SET status = 'Completed' WHERE id = ?", first.get("R2")!.poam_id);

  // A later assessment against the next edition: R1's item is still open, so it is linked; R2's was completed, so a new one.
  const b = start(p2.id, sys, "TEST second");
  saveResult(admin, b.id, "R1", { ...blank, result: "Partially satisfied", note: "TEST" });
  saveResult(admin, b.id, "R2", { ...blank, result: "Not satisfied", note: "TEST" });
  assert.deepEqual(raiseProfilePoams(admin, b.id), { made: 1, live: 1 });
  assert.equal(linkedPoams(b.id).get("R1")!.poam_id, first.get("R1")!.poam_id);
  assert.notEqual(linkedPoams(b.id).get("R2")!.poam_id, first.get("R2")!.poam_id);

  // Another system's open item is never linked.
  const c = start(p1.id, other, "TEST other system");
  saveResult(admin, c.id, "R1", { ...blank, result: "Not satisfied", note: "TEST" });
  assert.deepEqual(raiseProfilePoams(admin, c.id), { made: 1, live: 0 });
});
