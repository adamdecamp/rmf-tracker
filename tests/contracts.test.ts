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
