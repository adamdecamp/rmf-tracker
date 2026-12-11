// GRC tool exports through a column mapping (pure): value lists, dates, mapping checks, and rows to the records the OSCAL
// import plans. Rows are hand-written in the shape of a spreadsheet export (not any vendor's real format).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseValueMap, mappingProblems, mappedPoamItems, mappedResults, dateOf, GRC_VALUE_MAPS } from "../src/lib/grc-mapped-core.ts";

test("value lists: their value = RAMP value, case-insensitive, targets checked", () => {
  const r = parseValueMap("New=Open; In Progress=ongoing; Accepted=Risk Accepted; Done=Finished; junk", GRC_VALUE_MAPS.poam[0].targets);
  assert.deepEqual([...r.map], [["new", "Open"], ["in progress", "Ongoing"], ["accepted", "Risk Accepted"]]);
  assert.equal(r.problems.length, 2);
  assert.deepEqual([dateOf("2026-12-31T00:00:00Z"), dateOf("3/7/2027"), dateOf("46022"), dateOf("soon")], ["2026-12-31", "2027-03-07", "2025-12-31", null]);
});

test("mapping checks: required columns chosen and present, value lists valid", () => {
  const headers = ["Tracking ID", "Finding", "Status"];
  assert.deepEqual(mappingProblems("poam", { id: "Tracking ID", title: "Finding", status: "Status" }, headers), []);
  const p = mappingProblems("poam", { id: "Tracking ID", control: "Ctl", statusValues: "x=Nope" }, headers);
  assert.ok(p.some((x) => /column for Weakness/.test(x))); assert.ok(p.some((x) => /no column "Ctl"/.test(x))); assert.ok(p.some((x) => /"Nope" isn't one of/.test(x)));
});

test("POA&M rows: record ID as the item's ID, values translated, odd values and repeats reported", () => {
  const rows: Record<string, string>[] = [
    { "Tracking ID": "ARC-1", Finding: "Weak passwords", Ctl: "IA-5(1)", Sev: "Critical", Status: "In Progress", Due: "12/31/2026", Plan: "Enforce GPO" },
    { "Tracking ID": "ARC-2", Finding: "No banner", Ctl: "AC-8", Sev: "Medium", Status: "Closed", Due: "2027-01-15" },
    { "Tracking ID": "ARC-2", Finding: "duplicate", Ctl: "AC-8", Sev: "Low", Status: "New", Due: "" },
    { "Tracking ID": "ARC-3", Finding: "Odd", Ctl: "not a control", Sev: "Bad", Status: "Parked", Due: "someday" },
    { "Tracking ID": "", Finding: "no id", Ctl: "", Sev: "", Status: "", Due: "" },
  ];
  const m = { id: "Tracking ID", title: "Finding", control: "Ctl", severity: "Sev", status: "Status", due: "Due", remediation: "Plan",
    statusValues: "New=Open; In Progress=Ongoing; Closed=Completed", severityValues: "Critical=Very High; Medium=Moderate; Low=Low" };
  const r = mappedPoamItems(rows, m);
  assert.deepEqual(r.items.map((i) => [i.uuid, i.control, i.severity, i.status, i.deadline]), [["ARC-1", "ia-5.1", "Very High", "Ongoing", "2026-12-31"], ["ARC-2", "ac-8", "Moderate", "Completed", "2027-01-15"], ["ARC-3", null, null, null, null]]);
  assert.equal(r.items[0].remediation, "Enforce GPO");
  for (const re of [/1 row\(s\) without a record ID/, /1 row\(s\) repeat a record ID/, /Status values not in your list.*Parked/, /Severity values not in your list.*Bad/, /1 row\(s\) name a control RAMP can't read/, /1 row\(s\) have a date RAMP can't read/]) assert.ok(r.warnings.some((w) => re.test(w)), String(re));
});

test("assessment rows: grouped per assessment value into stable result IDs, results translated, objectives kept", () => {
  const rows = [
    { Control: "AC-2", Obj: "ac-2_obj.a-1", Outcome: "Fail", Test: "FY27", Note: "Types not defined", Ev: "Reviewed list" },
    { Control: "AC-2", Obj: "", Outcome: "Pass", Test: "FY27", Note: "", Ev: "" },
    { Control: "AU-2", Obj: "", Outcome: "N/A", Test: "FY27 cloud", Note: "", Ev: "" },
    { Control: "??", Obj: "", Outcome: "Pass", Test: "FY27", Note: "", Ev: "" },
    { Control: "SI-2", Obj: "", Outcome: "Maybe", Test: "FY27", Note: "", Ev: "" },
  ];
  const r = mappedResults(rows, { control: "Control", objective: "Obj", result: "Outcome", assessment: "Test", finding: "Note", evidence: "Ev", resultValues: "Pass=Satisfied; Fail=Other Than Satisfied; N/A=Not Applicable" }, { source: "Archer", fileTitle: "export" });
  assert.deepEqual(r.results.map((x) => [x.uuid, x.title, x.findings.length]), [["mapped:Archer:FY27", "FY27", 2], ["mapped:Archer:FY27 cloud", "FY27 cloud", 1]]);
  assert.deepEqual(r.results[0].findings.map((f) => [f.control, f.objective, f.result, f.finding, f.evidence]), [["ac-2", "ac-2_obj.a-1", "Other Than Satisfied", "Types not defined", "Reviewed list"], ["ac-2", "", "Satisfied", "", ""]]);
  assert.ok(r.warnings.some((w) => /1 row\(s\) without a control/.test(w))); assert.ok(r.warnings.some((w) => /Maybe/.test(w)));
  assert.equal(mappedResults(rows.slice(1, 2), { control: "Control", result: "Outcome", resultValues: "Pass=Satisfied" }, { source: "Archer", fileTitle: "q3 export" }).results[0].uuid, "mapped:Archer:q3 export");
});

test("control rows: one implementation per control, status and designation translated, odd values reported", async () => {
  const { mappedControls } = await import("../src/lib/grc-mapped-core.ts");
  const rows: Record<string, string>[] = [
    { Ctl: "AC-2", Status: "In Place", Narrative: "Accounts are reviewed monthly.", Owner: "ISSO", Type: "System" },
    { Ctl: "AC-2", Status: "Planned", Narrative: "dup", Owner: "", Type: "" },
    { Ctl: "PE-3", Status: "Inherited", Narrative: "", Owner: "", Type: "Inherited" },
    { Ctl: "IA-5(1)", Status: "Weird", Narrative: "x", Owner: "", Type: "Odd" },
    { Ctl: "nope", Status: "", Narrative: "", Owner: "", Type: "" },
  ];
  const r = mappedControls(rows, { control: "Ctl", status: "Status", statement: "Narrative", responsible: "Owner", designation: "Type", statusValues: "In Place=Implemented; Inherited=Implemented; Planned=Planned", designationValues: "System=System-Specific; Inherited=Common" });
  assert.deepEqual(r.controls.map((c) => [c.id, c.status, c.controlType, c.responsible]), [["ac-2", "Implemented", "System-Specific", "ISSO"], ["pe-3", "Implemented", "Common", ""], ["ia-5.1", null, null, ""]]);
  for (const re of [/1 row\(s\) without a control/, /1 row\(s\) repeat a control/, /status values not in your list.*Weird/i, /Designation values not in your list.*Odd/]) assert.ok(r.warnings.some((w) => re.test(w)), String(re));
});

test("dateOf refuses impossible dates", () => {
  assert.equal(dateOf("2027-02-30"), null);
  assert.equal(dateOf("13/45/2026"), null);
  assert.equal(dateOf("2/29/2028"), "2028-02-29");
  assert.equal(dateOf("2026-06-01T10:00:00Z"), "2026-06-01");
});
