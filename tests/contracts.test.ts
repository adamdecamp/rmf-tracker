import { test } from "node:test";
import assert from "node:assert/strict";
import { eligibility, isActive, type ContractSystem } from "../src/lib/contracts-core.ts";
import type { Standing } from "../src/lib/frameworks-core.ts";

const st = (state: Standing["state"], detail = ""): Standing => ({ target: "cmmc-l2-c3pao", state, tone: state === "Met" ? "ok" : state === "Conditional" ? "warn" : "bad", via: null, detail });
const sys = (name: string, o: Partial<ContractSystem>): ContractSystem => ({ system_id: 1, system: name, standing: st("Met"), affirmDue: "2027-06-01", validUntil: "2029-06-01", closeoutDue: null, ...o });
const today = "2026-11-28";

test("a contract is eligible when every linked system has the status and a current affirmation", () => {
  const c = { target: "cmmc-l2-c3pao", ends_on: "2028-09-30" };
  assert.deepEqual(eligibility(c, [sys("A", {}), sys("B", { standing: st("Conditional"), closeoutDue: "2027-03-01" })], today), {
    state: "Eligible", problems: [], warnings: ["B: Conditional status must be closed out by 2027-03-01, or it expires."],
  });
  const e = eligibility(c, [sys("A", { standing: st("Not assessed", "No completed assessment.") }), sys("B", { affirmDue: "2026-11-01" }), sys("C", { validUntil: "2027-12-31" })], today);
  assert.equal(e.state, "Not eligible");
  assert.deepEqual(e.problems, ["A: not assessed. No completed assessment.", "B: an affirmation is due (2026-11-01); eligibility needs a current affirmation in SPRS."]);
  assert.deepEqual(e.warnings, ["C: status runs to 2027-12-31, before the contract ends 2028-09-30; reassess within the period of performance."]);
  assert.equal(eligibility(c, [], today).state, "No systems");
  assert.equal(eligibility({ target: null, ends_on: null }, [sys("A", {})], today).state, "No CMMC level");
  assert.equal(isActive({ starts_on: "2026-01-01", ends_on: "2026-11-27" }, today), false);
  assert.equal(isActive({ starts_on: null, ends_on: null }, today), true);
});

test("subcontractor flow-down follows 32 CFR 170.23(a)", async () => {
  const { subRequirement } = await import("../src/lib/contracts-core.ts");
  assert.equal(subRequirement("cmmc-l2-self", "FCI"), "cmmc-l1", "(a)(1) FCI only");
  assert.equal(subRequirement("cmmc-l2-self", "CUI"), "cmmc-l2-self", "(a)(2) CUI");
  assert.equal(subRequirement("cmmc-l2-c3pao", "CUI"), "cmmc-l2-c3pao", "(a)(3) prime requires Level 2 (C3PAO)");
  assert.equal(subRequirement("cmmc-l3", "CUI"), "cmmc-l2-c3pao", "(a)(4) prime requires Level 3");
  assert.equal(subRequirement("cmmc-l1", "FCI"), "cmmc-l1");
  assert.equal(subRequirement("cmmc-l2-c3pao", ""), null);
  assert.equal(subRequirement("", "CUI"), null, "no CMMC requirement on the prime contract");
});

test("a subcontractor's standing: status, validity, Conditional closeout and annual affirmation", async () => {
  const { subStanding } = await import("../src/lib/contracts-core.ts");
  const today = "2026-11-29";
  const sub = (o: Record<string, unknown>) => ({ id: 1, contract_id: 1, name: "Acme Machining", cage: "1ABC2", handles: "CUI", required: "", status: "cmmc-l2-c3pao", conditional: 0, status_date: "2025-03-01", uid: "", affirmed_on: "2026-02-20", verified_on: null, poc: "", notes: "", ...o });
  const st = (o: Record<string, unknown>, prime = "cmmc-l2-c3pao") => { const x = subStanding(sub(o), prime, today); return `${x.state} | ${x.detail}`; };
  assert.equal(st({}), "Meets | Level 2 (C3PAO) since 2025-03-01, valid until 2028-03-01; next affirmation by 2027-02-20.".replace("Level 2 (C3PAO)", "CMMC Level 2 (C3PAO)"));
  assert.equal(st({ status: "cmmc-l3", status_date: "2026-01-10", affirmed_on: null }), "Meets | CMMC Level 3 (DIBCAC) since 2026-01-10, valid until 2029-01-10; next affirmation by 2027-01-10.", "a higher status satisfies");
  assert.equal(st({ status: "cmmc-l2-self" }), "Not met | Has CMMC Level 2 (Self); needs CMMC Level 2 (C3PAO) (32 CFR 170.23).");
  assert.equal(st({ status: "" }), "Not met | No CMMC status recorded; needs CMMC Level 2 (C3PAO).");
  assert.equal(st({ affirmed_on: "2025-03-01" }), "Affirmation due | Last affirmation 2025-03-01; an affirmation was due 2026-03-01 (32 CFR 170.22).");
  assert.equal(st({ conditional: 1, status_date: "2026-04-01", affirmed_on: null }), "Expired | Conditional CMMC Level 2 (C3PAO) expired 2026-09-28; the POA&M was due for closeout within 180 days.");
  assert.equal(st({ status: "cmmc-l1", handles: "FCI", status_date: "2025-10-01", affirmed_on: null }), "Expired | CMMC Level 1 (Self) expired 2026-10-01.");
  assert.equal(st({ handles: "" }), "Unknown | Record whether it handles FCI or CUI to know the status it needs.");
  assert.equal(st({}, ""), "Not required | The prime contract has no CMMC requirement.");
  assert.equal(st({ required: "cmmc-l3", handles: "CUI" }), "Not met | Has CMMC Level 2 (C3PAO); needs CMMC Level 3 (DIBCAC) (32 CFR 170.23).", "a requirement set for the subcontract (170.23(b))");
});
