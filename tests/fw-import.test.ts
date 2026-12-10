import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Bundle } from "../src/lib/frameworks-build-core.ts";
import { requirements } from "../src/lib/frameworks-core.ts";
import { parseResults, readResult, isResultsHeader } from "../src/lib/fw-import-core.ts";
import { parseCsv } from "../src/lib/table-core.ts";

const B: Bundle = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "frameworks", "frameworks.json"), "utf8"));
const L2 = requirements(B, "l2");

test("result spellings", () => {
  assert.deepEqual(["Met", "NOT MET", "not-met", "N/A", "na", "Not Applicable", "", "Not assessed", "maybe"].map(readResult), ["MET", "NOT MET", "NOT MET", "N/A", "N/A", "N/A", null, null, "bad"]);
});

test("this app's results CSV reads back, below its summary block", () => {
  const csv = [
    "Assessment,DMA CMMC Level 2 self-assessment 2026", "Result,Final Level 2 (Self)", "Status,Completed", "",
    "Requirement,Family,Title,Requirement text,Result,Points deducted,Partially effective,POA&M permitted,POA&M item,POA&M status,Objectives assessed,Notes",
    'AC.L2-3.1.1,Access Control,,"Limit system access, ...",MET,,,No,,,6 of 6,Accounts reviewed quarterly.',
    "3.1.2,Access Control,,x,not met,,,,,,,",
    "SC.L2-3.13.11,System and Communications Protection,,x,NOT MET,3,Yes,Yes,,,,FIPS module pending",
    "AC.L2-3.1.3,Access Control,,x,,,,,,,,",
    "AC.L2-3.1.1,Access Control,,x,MET,,,,,,,",
    "XX.L2-9.9.9,Nowhere,,x,MET,,,,,,,",
    "AC.L2-3.1.4,Access Control,,x,sometimes,,,,,,,",
    "AC.L2-3.1.5,Access Control,,x,MET,,Yes,,,,,",
  ].join("\n");
  const rows = parseCsv(csv);
  const start = rows.findIndex(isResultsHeader);
  assert.equal(start, 3, "the summary rows above are skipped; only the table header has both columns");
  const p = parseResults(rows.slice(start), L2);
  assert.deepEqual(p.rows.map((r) => [r.req, r.result, r.partial, r.note]), [
    ["AC.L2-3.1.1", "MET", false, "Accounts reviewed quarterly."],
    ["AC.L2-3.1.2", "NOT MET", false, ""],
    ["SC.L2-3.13.11", "NOT MET", true, "FIPS module pending"],
    ["AC.L2-3.1.3", null, false, ""],
    ["AC.L2-3.1.5", "MET", false, ""],
  ], "the SP 800-171 number 3.1.2 names AC.L2-3.1.2");
  assert.deepEqual(p.problems, [
    "Row 6: AC.L2-3.1.1 appears more than once.",
    'Row 7: "XX.L2-9.9.9" is not a requirement of this assessment.',
    'Row 8: "sometimes" is not MET, NOT MET or N/A.',
    "Row 9: AC.L2-3.1.5 has no partially effective scoring; the mark is ignored.",
  ]);
  assert.deepEqual(parseResults([["Name", "Value"]], L2).problems, ["No header row with a Requirement (or Objective) column and a Result column was found."]);
});

test("a C3PAO findings workbook: its column names, and one row per assessment objective", () => {
  const rows = parseCsv([
    "Security Requirement,Assessment Objective,Determination,Assessor Comments",
    "AC.L2-3.1.1,3.1.1[a],Met,Accounts listed",
    "AC.L2-3.1.1,[b],Other than satisfied,Two shared accounts",
    ",AC.L2-3.1.2[a],MET,",
    "AC.L2-3.1.1,a,MET,",
    "AC.L2-3.1.1,[z],MET,",
    "AC.L2-3.1.3,,NOT MET,No flow control",
  ].join("\n"));
  assert.ok(isResultsHeader(rows[0]));
  const p = parseResults(rows, L2);
  assert.deepEqual(p.objectives.map((o) => [o.req, o.obj, o.result, o.note]), [
    ["AC.L2-3.1.1", "3.1.1[a]", "MET", "Accounts listed"],
    ["AC.L2-3.1.1", "3.1.1[b]", "NOT MET", "Two shared accounts"],
    ["AC.L2-3.1.2", "3.1.2[a]", "MET", ""],
  ], "the objective's id, the requirement's id with its letter, or the letter alone");
  assert.deepEqual(p.rows.map((r) => [r.req, r.result, r.note]), [["AC.L2-3.1.3", "NOT MET", "No flow control"]]);
  assert.deepEqual(p.problems, ["Row 5: objective 3.1.1[a] appears more than once.", 'Row 6: "[z]" is not an assessment objective of AC.L2-3.1.1.']);
});

test("this app's objectives CSV reads back: the objective result counts, the requirement result is derived", () => {
  const rows = parseCsv(["Requirement,Objective,Objective text,Objective result,Requirement result", "AC.L2-3.1.1,3.1.1[a],x,MET,NOT MET", "AC.L2-3.1.1,3.1.1[b],x,,NOT MET"].join("\n"));
  const p = parseResults(rows, L2);
  assert.deepEqual(p.objectives.map((o) => [o.obj, o.result]), [["3.1.1[a]", "MET"], ["3.1.1[b]", null]]);
  assert.deepEqual(p.rows, []);
});
