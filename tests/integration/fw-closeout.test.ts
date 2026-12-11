// A CMMC Conditional status: the POA&M closeout (32 CFR 170.21) within 180 days once every NOT MET requirement is MET,
// and affirmations of continuing compliance (32 CFR 170.22).
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { reqs, createFwAssessment, fwAssessment, saveQuick, completeFwAssessment, closeoutFwAssessment, recordAffirmation, reopenFwAssessment, deleteFwAssessment } from "../../src/lib/frameworks.ts";
import { system, user } from "./fixtures.ts";

const m = (name: string) => ({ name, scope: "", cage_codes: "", assessor: "", assessment_uid: "", ssp_ref: "" });
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const aff = (o: Partial<{ affirmed_on: string; occasion: string; official: string; official_title: string; contact: string }> = {}) =>
  ({ affirmed_on: day(0), occasion: "Conditional status", official: "Pat Lee", official_title: "CISO", contact: "pat@example.test", ...o });

test("Conditional CMMC status: closeout within 180 days, affirmations, and the record stays", () => {
  const admin = user({ admin: true, name: "TEST closeout admin" });
  const sid = system("TEST closeout system");
  const ids = reqs("l2").map((r) => r.id);
  const gap = "AC.L2-3.1.3"; // a 1-point requirement: NOT MET still allows a Conditional status
  const results = (notMet: string[]) => ids.map((id) => ({ req: id, result: notMet.includes(id) ? "NOT MET" : "MET", partial: false }));

  const a = createFwAssessment(admin, sid, "cmmc-l2-self", m("TEST closeout L2"));
  saveQuick(admin, fwAssessment(a)!, results([gap]));
  assert.throws(() => closeoutFwAssessment(admin, fwAssessment(a)!, day(0)), /Only a Conditional status/, "not before it is completed");
  assert.throws(() => recordAffirmation(admin, fwAssessment(a)!, aff()), /Final or Conditional/);

  const status = day(-30);
  completeFwAssessment(admin, fwAssessment(a)!, day(-31), status);
  assert.equal(fwAssessment(a)!.outcome, "Conditional");

  // Affirmations: dated on or after the status date, not in the future, naming the official.
  assert.throws(() => recordAffirmation(admin, fwAssessment(a)!, aff({ affirmed_on: day(-40) })), /on or after the CMMC Status Date/);
  assert.throws(() => recordAffirmation(admin, fwAssessment(a)!, aff({ affirmed_on: day(1) })), /not in the future/);
  assert.throws(() => recordAffirmation(admin, fwAssessment(a)!, aff({ affirmed_on: "2026-02-30" })), /CMMC Status Date/, "not a real day");
  assert.throws(() => recordAffirmation(admin, fwAssessment(a)!, aff({ contact: " " })), /Affirming Official/);
  assert.throws(() => recordAffirmation(admin, fwAssessment(a)!, aff({ occasion: "Whenever" })), /Choose what/);
  recordAffirmation(admin, fwAssessment(a)!, aff({ affirmed_on: status }));
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM fw_affirmations WHERE assessment_id = ?", a)!.n, 1);

  // Closeout: refused while the requirement is still NOT MET, or dated before the status date or in the future.
  assert.throws(() => closeoutFwAssessment(admin, fwAssessment(a)!, day(0)), /still NOT MET/);
  run("UPDATE fw_results SET result = 'MET' WHERE assessment_id = ? AND req_id = ?", a, gap);
  assert.throws(() => closeoutFwAssessment(admin, fwAssessment(a)!, day(-35)), /on or after the CMMC Status Date/);
  assert.throws(() => closeoutFwAssessment(admin, fwAssessment(a)!, day(1)), /not in the future/);
  closeoutFwAssessment(admin, fwAssessment(a)!, day(0));
  const done = fwAssessment(a)!;
  assert.deepEqual([done.outcome, done.closeout_on, done.status_date], ["Final", day(0), status], "Final, keeping the Conditional status date");
  assert.throws(() => closeoutFwAssessment(admin, done, day(0)), /Only a Conditional status/, "closed out once");
  assert.throws(() => reopenFwAssessment(admin, done, "fix a typo"), /closed-out assessment can't be reopened/);
  assert.throws(() => deleteFwAssessment(admin, done), /kept as a record/);
  recordAffirmation(admin, done, aff({ occasion: "POA&M closeout" }));
  assert.deepEqual(all<{ occasion: string }>("SELECT occasion FROM fw_affirmations WHERE assessment_id = ? ORDER BY id", a).map((r) => r.occasion), ["Conditional status", "POA&M closeout"]);
});

test("a Conditional status past 180 days can't be closed out", () => {
  const admin = user({ admin: true, name: "TEST closeout late" });
  const sid = system("TEST closeout late system");
  const ids = reqs("l2").map((r) => r.id);
  const a = createFwAssessment(admin, sid, "cmmc-l2-self", m("TEST closeout late L2"));
  saveQuick(admin, fwAssessment(a)!, ids.map((id) => ({ req: id, result: id === "AC.L2-3.1.3" ? "NOT MET" : "MET", partial: false })));
  completeFwAssessment(admin, fwAssessment(a)!, day(-200), day(-200));
  assert.equal(fwAssessment(a)!.outcome, "Conditional");
  run("UPDATE fw_results SET result = 'MET' WHERE assessment_id = ?", a);
  assert.throws(() => closeoutFwAssessment(admin, fwAssessment(a)!, day(0)), /deadline was .* expired/);
  assert.equal(fwAssessment(a)!.closeout_on, null);
});
