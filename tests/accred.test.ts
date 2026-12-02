// Accreditation program workflows: the engine, and FedRAMP Certification's stages and checks from the 2026 rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, valuesProblem, withinMonths, addMonthsIso, type Facts, type ItemState } from "../src/lib/accred-core.ts";
import { FEDRAMP_PROGRAM as P, bslId } from "../src/lib/accred-fedramp.ts";

const f = (o: Record<string, unknown> = {}): Facts => ({ systemId: 1, frType: "Rev5", frPath: "Agency", frClass: "C", frId: "FR1", cpoGaps: [], mustUnanswered: 0, ksisUnanswered: 0,
  bslMissing: [], bslTotal: 300, blankParams: 0, ocrCount: 1, signoffs: { fedramp_apply: "Approved" }, marketplaceStatus: null, ...o });
const S = (values: Record<string, string>, attested = false): ItemState => ({ values, attested, by: null, at: null });
const stageIds = (x: ReturnType<typeof evaluate>) => x.stages.map((s) => s.stage.id);
const item = (x: ReturnType<typeof evaluate>, id: string) => x.stages.flatMap((s) => s.items).find((i) => i.item.id === id);

test("stages and steps follow the profile: agency stage only on the Rev5 Agency path; Class A and 20x steps", () => {
  assert.deepEqual(stageIds(evaluate(P, f(), {}, "2026-12-01")), ["profile", "marketplace", "package", "assessment", "agency", "apply", "decision"]);
  assert.ok(!stageIds(evaluate(P, f({ frPath: "Program" }), {}, "2026-12-01")).includes("agency"));
  const a = evaluate(P, f({ frType: "20x", frPath: "Program", frClass: "A" }), {}, "2026-12-01");
  assert.ok(item(a, "cla-asf") && item(a, "fia-a") && item(a, "ksi") && item(a, "pop"));
  assert.equal(item(a, "fia"), undefined, "the fresh independent assessment is optional for Class A");
  assert.equal(item(a, "dla"), undefined);
  assert.equal(item(a, "bsl"), undefined, "the Rev5 control list is for Rev5");
});

test("automatic checks read RAMP's records; the current stage is the first not done", () => {
  const x = evaluate(P, f({ cpoGaps: ["a Sales contact"], mustUnanswered: 3, bslMissing: ["CA-8"], blankParams: 2, ocrCount: 0 }), {}, "2026-12-01");
  assert.equal(x.current!.stage.id, "marketplace");
  assert.match(item(x, "cpo")!.check!.detail, /a Sales contact/);
  assert.match(item(x, "sdr")!.check!.detail, /3 MUST rule/);
  assert.match(item(x, "bsl")!.check!.detail, /CA-8/);
  assert.equal(item(x, "fcp")!.status, "done");
  assert.equal(evaluate(P, f({ frType: "" }), {}, "2026-12-01").current!.stage.id, "profile");
});

test("application: the package verified within 7 days before applying, and the assessment within 3 months (classes B to D)", () => {
  const base = { fia: S({ assessor: "Example 3PAO", assessor_id: "123456", completed: "2026-10-01" }), "fcp-fresh": S({ verified: "2026-11-28" }), afc: S({ applied: "2026-12-01" }) };
  assert.equal(item(evaluate(P, f(), base, "2026-12-02"), "afc")!.status, "done");
  assert.match(item(evaluate(P, f(), { ...base, "fcp-fresh": S({ verified: "2026-11-20" }) }, "2026-12-02"), "afc")!.check!.detail, /7 days/);
  assert.match(item(evaluate(P, f(), { ...base, fia: S({ assessor: "X", assessor_id: "123456", completed: "2026-08-15" }) }, "2026-12-02"), "afc")!.check!.detail, /3 months/);
  assert.equal(item(evaluate(P, f({ frClass: "A", frType: "20x", frPath: "Program" }), { ...base, fia: S({}) }, "2026-12-02"), "afc")!.status, "done", "Class A needs no fresh assessment");
  assert.match(item(evaluate(P, f(), { fia: S({ assessor: "X", assessor_id: "12AB", completed: "2026-10-01" }) }, "2026-12-02"), "fia")!.check!.detail, /six digits/);
});

test("Marketplace: progress updated within 3 months; assessment scheduled within 2 years of listing", () => {
  assert.equal(item(evaluate(P, f(), { dcp: S({ where: "trust.example.com", updated: "2026-09-15" }) }, "2026-12-01"), "dcp")!.status, "done");
  assert.equal(item(evaluate(P, f(), { dcp: S({ where: "trust.example.com", updated: "2026-08-15" }) }, "2026-12-01"), "dcp")!.status, "open");
  const st = (sched: string) => item(evaluate(P, f(), { listed: S({ listed: "2026-01-10" }), dla: S({ scheduled: sched }) }, "2026-12-01"), "dla")!;
  assert.equal(st("2027-12-01").status, "done");
  assert.match(st("2028-02-01").check!.detail, /after 2028-01-10/);
});

test("attestations count only when confirmed; record steps need their required fields; values are checked", () => {
  assert.equal(item(evaluate(P, f(), { mra: S({}, true) }, "2026-12-01"), "mra")!.status, "done");
  assert.equal(item(evaluate(P, f(), { mra: S({}, false) }, "2026-12-01"), "mra")!.status, "open");
  assert.equal(item(evaluate(P, f(), { pml: S({}) }, "2026-12-01"), "pml")!.status, "open");
  const outcome = P.stages.find((s) => s.id === "decision")!.items[0];
  assert.match(valuesProblem(outcome, { outcome: "Approved-ish" })!, /from the list/);
  assert.match(valuesProblem(outcome, { on: "Dec 1" })!, /a date/);
  assert.equal(valuesProblem(outcome, { outcome: "Certified", on: "2026-12-01" }), null);
  assert.equal(item(evaluate(P, f(), { outcome: S({ outcome: "Certified", on: "2027-03-01" }) }, "2027-03-02"), "outcome")!.status, "done");
  assert.equal(item(evaluate(P, f(), { outcome: S({ outcome: "Returned for corrections", on: "2027-03-01" }) }, "2027-03-02"), "outcome")!.status, "open");
});

test("helpers: FRC-CSF-BSL control names, months, within-months", () => {
  assert.deepEqual(["AC-02 (01)", "AC-02", "SI-04 (04)", "bogus"].map(bslId), ["ac-2.1", "ac-2", "si-4.4", null]);
  assert.equal(addMonthsIso("2026-11-30", 3), "2027-02-28");
  assert.equal(withinMonths("2026-09-01", "2026-12-01", 3, "Done").ok, true);
  assert.equal(withinMonths("2026-08-31", "2026-12-01", 3, "Done").ok, false);
  assert.equal(withinMonths("2026-12-05", "2026-12-01", 3, "Done").ok, false, "not in the future");
});
