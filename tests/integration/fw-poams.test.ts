// POA&M items for NOT MET 800-171 / CMMC requirements: one item per requirement across a system's assessments, carried
// forward with the results, and completed when the requirement is met.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, get } from "../../src/lib/db.ts";
import { reqs } from "../../src/lib/frameworks.ts";
import { createFwAssessment, fwAssessment, saveQuick, completeFwAssessment, raiseFwPoams, fwResults, fwPoamOrigin, completeFwPoams, confirmCarried } from "../../src/lib/frameworks.ts";
import { system, user } from "./fixtures.ts";

const m = (name: string) => ({ name, scope: "", cage_codes: "", assessor: "", assessment_uid: "", ssp_ref: "" });
const count = (sid: number) => get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ?", sid)!.n;

test("raiseFwPoams links an item still open from another assessment instead of raising a duplicate", () => {
  const admin = user({ admin: true, name: "TEST fwp admin" });
  const sid = system("TEST fwp system");
  const ids = reqs("r2").map((r) => r.id);
  const [r1, r2, r3] = ids;
  const all = (notMet: string[]) => ids.map((id) => ({ req: id, result: notMet.includes(id) ? "NOT MET" : "MET", partial: false }));

  // First assessment: two NOT MET, two items raised.
  const a = createFwAssessment(admin, sid, "nist-171r2", m("TEST fwp 2025"));
  saveQuick(admin, fwAssessment(a)!, all([r1, r2]));
  assert.equal(raiseFwPoams(admin, fwAssessment(a)!), 2);
  assert.equal(raiseFwPoams(admin, fwAssessment(a)!), 0, "raising again changes nothing");
  const p1 = fwResults(a).get(r1)!.poam_id!, p2 = fwResults(a).get(r2)!.poam_id!;
  completeFwAssessment(admin, fwAssessment(a)!, "2025-06-01", null);

  // Carried forward: the open items stay linked; a completed item does not.
  run("UPDATE poam_items SET status = 'Completed' WHERE id = ?", p2);
  const b = createFwAssessment(admin, sid, "nist-171r2", m("TEST fwp 2026 carried"), a);
  assert.equal(fwResults(b).get(r1)!.poam_id, p1);
  assert.equal(fwResults(b).get(r2)!.poam_id, null);
  confirmCarried(admin, fwAssessment(b)!, ids);

  // A fresh assessment finds the same requirement NOT MET again: it links the open item, and raises only the new one.
  const c = createFwAssessment(admin, sid, "nist-171r2", m("TEST fwp 2026 fresh"));
  saveQuick(admin, fwAssessment(c)!, all([r1, r2, r3]));
  const before = count(sid);
  assert.equal(raiseFwPoams(admin, fwAssessment(c)!), 2, "r2 (its item was completed) and r3 get new items");
  assert.equal(count(sid), before + 2);
  assert.equal(fwResults(c).get(r1)!.poam_id, p1, "r1 links the item that is still open");
  assert.notEqual(fwResults(c).get(r2)!.poam_id, p2);
  assert.equal(fwPoamOrigin(p1)!.assessment.id, c, "the item's origin is the latest assessment that links it");

  // Met in the fresh assessment: the shared item is completed once.
  saveQuick(admin, fwAssessment(c)!, all([r2, r3]));
  const done = completeFwPoams(admin, fwAssessment(c)!);
  assert.ok(done.done.includes(p1) || done.requested.includes(p1));
  assert.equal(done.done.filter((x) => x === p1).length + done.requested.filter((x) => x === p1).length, 1);
});

test("other systems' items are never linked", () => {
  const admin = user({ admin: true, name: "TEST fwp admin 2" });
  const s1 = system("TEST fwp one"), s2 = system("TEST fwp two");
  const ids = reqs("r2").map((r) => r.id);
  const all = ids.map((id, i) => ({ req: id, result: i === 0 ? "NOT MET" : "MET", partial: false }));
  const a1 = createFwAssessment(admin, s1, "nist-171r2", m("TEST fwp s1"));
  saveQuick(admin, fwAssessment(a1)!, all);
  assert.equal(raiseFwPoams(admin, fwAssessment(a1)!), 1);
  const a2 = createFwAssessment(admin, s2, "nist-171r2", m("TEST fwp s2"));
  saveQuick(admin, fwAssessment(a2)!, all);
  assert.equal(raiseFwPoams(admin, fwAssessment(a2)!), 1);
  assert.notEqual(fwResults(a1).get(ids[0])!.poam_id, fwResults(a2).get(ids[0])!.poam_id);
});
