import { test } from "node:test";
import assert from "node:assert/strict";
import { checkStatement, checkAll, overlap, tally, DUPLICATE_AT, type Input } from "../src/lib/statement-quality-core.ts";

const AC2 = "a. Define and document the types of accounts allowed and specifically prohibited for use within the system;\nb. Assign account managers;\nc. Require [Assignment: organization-defined prerequisites and criteria] for group and role membership;";
const good = "The ISSO reviews all accounts in Active Directory every 90 days using the quarterly access report, disables accounts inactive for 35 days, and records each review in the AC-2 log.";
const base: Input = { statement: good, status: "Implemented", controlText: AC2, responsibleRole: "ISSO" };

test("a good statement passes", () => {
  assert.deepEqual(checkStatement(base), []);
});

test("placeholders, inline TODOs and fill-in brackets", () => {
  for (const s of ["TBD", "Implementation not yet documented.", "N/A", "See SSP", "to be determined", "xxx", "..."]) assert.deepEqual(checkStatement({ ...base, statement: s }), ["placeholder"], s);
  assert.ok(checkStatement({ ...base, statement: `${good} TODO: add the tool name.` }).includes("placeholder"));
  assert.ok(checkStatement({ ...base, statement: `${good} [Insert the review frequency]` }).includes("placeholder"));
});

test("too short, but a blank statement is left to the readiness check", () => {
  assert.deepEqual(checkStatement({ ...base, statement: "Accounts are managed by IT." }), ["too-short"]);
  assert.deepEqual(checkStatement({ ...base, statement: "" }), []);
});

test("copied control text is flagged; a statement that only quotes a phrase is not", () => {
  const copied = "Define and document the types of accounts allowed and specifically prohibited for use within the system; assign account managers; require prerequisites and criteria for group and role membership.";
  assert.ok(overlap(copied, AC2) > 0.6);
  assert.ok(checkStatement({ ...base, statement: copied }).includes("copied-control"));
  assert.ok(overlap(good, AC2) < 0.3);
});

test("future tense: planning words on an implemented control, not behavior", () => {
  assert.ok(checkStatement({ ...base, statement: `${good} MFA will be implemented next quarter.` }).includes("future-tense"));
  assert.ok(checkStatement({ ...base, statement: `${good} The team plans to deploy a PAM tool.` }).includes("future-tense"));
  assert.ok(!checkStatement({ ...base, statement: `${good} The system will lock the account after three failed attempts.` }).includes("future-tense"));
  assert.ok(!checkStatement({ ...base, status: "Planned", statement: `${good} MFA will be implemented next quarter.` }).includes("future-tense"), "fine on a planned control");
});

test("unfilled parameters", () => {
  assert.ok(checkStatement({ ...base, statement: `${good} Accounts are reviewed [Assignment: organization-defined frequency].` }).includes("unfilled-parameter"));
  assert.ok(checkStatement({ ...base, statement: `${good} {{ insert: param, ac-02_odp.01 }}` }).includes("unfilled-parameter"));
});

test("no responsible role: neither the field nor the statement names one", () => {
  const anon = "Accounts are reviewed every 90 days using the quarterly access report, inactive accounts are disabled after 35 days, and reviews are logged.";
  assert.deepEqual(checkStatement({ ...base, responsibleRole: "", statement: anon }), ["no-role"]);
  assert.deepEqual(checkStatement({ ...base, responsibleRole: "", statement: good }), [], "the statement names the ISSO");
  assert.deepEqual(checkStatement({ ...base, responsibleRole: "Help desk", statement: anon }), []);
});

test("not applicable needs a reason", () => {
  assert.deepEqual(checkStatement({ ...base, status: "Not Applicable", statement: "N/A" }), ["na-unexplained"]);
  assert.deepEqual(checkStatement({ ...base, status: "Not Applicable", statement: "", justification: "The system has no wireless capability; all radios are removed." }), []);
  assert.deepEqual(checkStatement({ ...base, status: "Not Applicable", statement: "The system has no wireless capability at all." }), []);
});

test("the same statement on many controls is flagged on each; fewer is fine", () => {
  const rows = Array.from({ length: DUPLICATE_AT }, (_, i) => ({ control_id: `ac-${i + 1}`, label: `AC-${i + 1}`, ...base }));
  const f = checkAll(rows);
  assert.equal(f.length, DUPLICATE_AT);
  assert.ok(f.every((x) => x.issues.includes("duplicate")));
  assert.deepEqual(checkAll(rows.slice(0, DUPLICATE_AT - 1)), []);
  assert.deepEqual(tally(f), [{ issue: "duplicate", label: "Same text on many controls", n: DUPLICATE_AT }]);
});
