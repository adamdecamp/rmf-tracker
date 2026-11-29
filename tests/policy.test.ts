import { test } from "node:test";
import assert from "node:assert/strict";
import { familyOfDashOne, addMonths, docState, coverage, dashOneResult, docProblem, type Doc } from "../src/lib/policy-core.ts";

const today = "2026-11-28";
let n = 0;
const doc = (o: Partial<Doc> = {}): Doc => ({ id: ++n, family: "ac", kind: "Policy", title: "Access Control Policy", status: "Approved", approved_date: "2026-03-01", last_review: null, review_months: 12, ...o });

test("-1 controls and dates", () => {
  assert.equal(familyOfDashOne("ac-1"), "ac");
  assert.equal(familyOfDashOne("r4_sa-1"), "sa");
  assert.equal(familyOfDashOne("ac-11"), null);
  assert.equal(familyOfDashOne("ac-1.1"), null);
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2025-11-28", 12), "2026-11-28");
});

test("document state", () => {
  assert.deepEqual(docState(doc(), today), { state: "Current", next: "2027-03-01" });
  assert.deepEqual(docState(doc({ approved_date: "2025-12-15" }), today), { state: "Review due soon", next: "2026-12-15" });
  assert.deepEqual(docState(doc({ approved_date: "2025-06-01" }), today), { state: "Review overdue", next: "2026-06-01" });
  assert.equal(docState(doc({ approved_date: "2025-06-01", last_review: "2026-06-01" }), today).next, "2027-06-01");
  assert.equal(docState(doc({ status: "Draft" }), today).state, "Draft");
  assert.equal(docState(doc({ status: "Retired" }), today).state, "Retired");
});

test("family coverage", () => {
  assert.equal(coverage("ac", [], today).state, "Missing both");
  assert.equal(coverage("ac", [doc({ kind: "Policy and procedures" })], today).state, "Covered");
  assert.equal(coverage("ac", [doc(), doc({ kind: "Procedure" })], today).state, "Covered");
  assert.equal(coverage("ac", [doc()], today).state, "Missing procedures");
  assert.equal(coverage("ac", [doc({ kind: "Procedure" })], today).state, "Missing policy");
  assert.equal(coverage("ac", [doc({ status: "Draft" }), doc({ kind: "Procedure", status: "Draft" })], today).state, "Drafts only");
  assert.equal(coverage("ac", [doc({ approved_date: "2025-01-01" }), doc({ kind: "Procedure" })], today).state, "Review overdue");
  // A retired document does not count; an in-date replacement does.
  assert.equal(coverage("ac", [doc({ kind: "Policy and procedures", status: "Retired" })], today).state, "Missing both");
  assert.equal(coverage("ac", [doc({ approved_date: "2025-01-01" }), doc(), doc({ kind: "Procedure" })], today).state, "Covered");
  assert.equal(coverage("at", [doc({ kind: "Policy and procedures" })], today).state, "Missing both");
  const r = dashOneResult(coverage("ac", [doc()], today), "AC-1");
  assert.equal(r.result, "Other Than Satisfied");
  assert.match(r.finding, /AC-1: No procedures on file/);
});

test("validation", () => {
  const base = { family: "ac", kind: "Policy", title: "AC Policy", status: "Approved", approved_date: "2026-01-01", review_months: 12, last_review: null };
  const fam = ["ac", "at"];
  assert.equal(docProblem(base, fam, today), null);
  assert.match(docProblem({ ...base, family: "zz" }, fam, today)!, /family/);
  assert.match(docProblem({ ...base, approved_date: null }, fam, today)!, /approval date/);
  assert.match(docProblem({ ...base, approved_date: "2027-01-01" }, fam, today)!, /future/);
  assert.match(docProblem({ ...base, review_months: 0 }, fam, today)!, /1 to 60/);
  assert.match(docProblem({ ...base, last_review: "2025-01-01" }, fam, today)!, /before the approval/);
  assert.equal(docProblem({ ...base, status: "Draft", approved_date: null }, fam, today), null);
});
