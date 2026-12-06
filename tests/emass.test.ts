import { test } from "node:test";
import assert from "node:assert/strict";
import { controlAcronym, vulnDescription, usDate, emassStatus, residualRisk, securityChecks, devicesAffected, poamColumns, poamRows, poamIssues, testRows, lastFirst, compliance, type PoamIn } from "../src/lib/emass-core.ts";
import { xlsx, colName } from "../src/lib/xlsx.ts";
import { unzipEntries } from "../src/lib/stig-core.ts";

const base: PoamIn = {
  id: 7, weakness: "CAT I Plugin 990002: TEST SMB Signing not required", description: "Source: ACAS / Nessus\nAffected hosts (2): db01.example.test, web01.example.test",
  control: "si-2", source: "ACAS / Nessus", assessment: null, severity: "High", likelihood: "High", impact: "Moderate", status: "Open", poc: "J. Smith",
  resources: "Patch window", scheduled_completion: "2026-12-30", remediation_plan: "Apply vendor fix.", risk_acceptance: "", completed_at: null,
  milestones: [
    { description: "Test patch", due_date: "2026-12-10", status: "Completed", completed_at: "2026-12-09T10:00:00Z" },
    { description: "Deploy patch", due_date: "2026-12-20", status: "Pending", completed_at: null },
  ],
};

test("value mapping to eMASS vocabulary", () => {
  assert.equal(controlAcronym("ac-2.1"), "AC-2(1)");
  assert.equal(controlAcronym("r4_ac-17.2"), "AC-17(2)");
  assert.equal(controlAcronym(null), "");
  assert.equal(usDate("2026-12-30"), "12/30/2026");
  assert.equal(usDate("2026-12-09T10:00:00Z"), "12/09/2026");
  assert.deepEqual(["Open", "Ongoing", "Completed", "Closed", "Risk Accepted"].map(emassStatus), ["Ongoing", "Ongoing", "Completed", "Completed", "Risk Accepted"]);
  assert.equal(residualRisk("High", "Moderate"), "Moderate");
  assert.equal(residualRisk("Very High", "Very High"), "Very High");
  assert.equal(residualRisk("Very Low", "Very High"), "Low");
  assert.equal(residualRisk(null, "High"), "");
  assert.equal(securityChecks({ weakness: "CAT II V-900002 TEST-00-000001: x", description: "" }), "V-900002");
  assert.equal(securityChecks(base), "990002");
  assert.equal(devicesAffected(base.description), "db01.example.test; web01.example.test");
  assert.equal(vulnDescription({ weakness: "AT-2: 1 of 5 users lack evidence.", description: "1 of 5 users lack evidence.\nBravo, Ben: missing" }), "AT-2: 1 of 5 users lack evidence.\nBravo, Ben: missing");
  assert.equal(vulnDescription({ weakness: "W", description: "" }), "W");
  assert.equal(vulnDescription({ weakness: "W", description: "D" }), "W\nD");
  assert.equal(lastFirst("Joe Q Smith"), "Smith, Joe Q");
  assert.equal(lastFirst("Smith, Joe"), "Smith, Joe");
  assert.deepEqual(["Satisfied", "Other Than Satisfied", "Not Applicable"].map(compliance), ["Compliant", "Non-Compliant", "Not Applicable"]);
});

test("POA&M columns per branch layout", () => {
  const navy = poamColumns("navy");
  assert.equal(navy.length, 33);
  assert.equal(navy[2], "Control Vulnerability Description", "column C");
  assert.equal(navy[32], "Resulting Residual Risk after Proposed Mitigations", "column AG");
  assert.equal(colName(32), "AG");
  assert.ok(!poamColumns("usmc").includes("Resulting Residual Risk after Proposed Mitigations"));
  const army = poamColumns("army");
  for (const c of ["Predisposing Conditions", "Threat Description", "Resulting Residual Risk after Proposed Mitigations"]) assert.ok(!army.includes(c));
  assert.ok(army.includes("Mitigations"));
});

test("POA&M rows: one per milestone, Risk Accepted without dates or milestones", () => {
  const { cols, rows } = poamRows([base, { ...base, id: 8, status: "Risk Accepted", risk_acceptance: "AO accepted 2026-11-01." }, { ...base, id: 9, milestones: [] }], { branch: "navy", org: "Test Program Office", systemTag: "DMA" });
  const c = (r: number, name: string) => rows[r][cols.indexOf(name as never)];
  assert.equal(rows.length, 4);
  assert.equal(c(0, "Milestone ID"), 1);
  assert.equal(c(0, "Milestone Completion Date"), "12/09/2026");
  assert.equal(c(1, "Milestone Completion Date"), "");
  assert.equal(c(1, "Control Vulnerability Description"), c(0, "Control Vulnerability Description"), "item columns repeat");
  assert.equal(c(0, "Controls / APs"), "SI-2");
  assert.equal(c(0, "POA&M Status"), "Ongoing");
  assert.equal(c(0, "Office/Org"), "Test Program Office / J. Smith");
  assert.equal(c(0, "Residual Risk Level"), "Moderate");
  assert.equal(c(0, "External UID"), "DMA-7");
  assert.equal(c(2, "POA&M Status"), "Risk Accepted");
  assert.equal(c(2, "POA&M Scheduled Completion Date"), "");
  assert.equal(c(2, "Milestone ID"), "");
  assert.match(String(c(2, "Comments")), /AO accepted/);
  assert.equal(c(3, "Milestone Description"), "");
});

test("POA&M checks flag what eMASS rejects", () => {
  assert.deepEqual(poamIssues(base, "Org").filter((i) => i.level === "Error"), []);
  const msgs = poamIssues({ ...base, milestones: [], resources: "", poc: "" }, "").map((i) => i.message).join("\n");
  assert.match(msgs, /Office\/Org/);
  assert.match(msgs, /Resources Required/);
  assert.match(msgs, /at least one milestone/);
  assert.match(poamIssues({ ...base, status: "Completed" }, "Org").map((i) => i.message).join(), /no completion date/);
  assert.match(poamIssues({ ...base, milestones: [{ description: "late", due_date: "2027-03-01", status: "Pending", completed_at: null }] }, "Org").map((i) => i.message).join(), /after the item's scheduled completion/);
});

test("test result rows: one per CCI, blank CCI when unmapped", () => {
  const rows = testRows([
    { control: "ac-2.1", ccis: ["CCI-000015"], result: "Other Than Satisfied", date: "2026-11-20", testedBy: "Test Assessor", methods: "Test", evidence: "Checked", finding: "Not automated" },
    { control: "pt-1", ccis: [], result: "Satisfied", date: "2026-11-20", testedBy: "Smith, Joe", methods: "", evidence: "", finding: "" },
  ]);
  assert.deepEqual(rows[0].slice(0, 6), ["AC-2(1)", "CCI-000015", "", "Non-Compliant", "11/20/2026", "Assessor, Test"]);
  assert.match(String(rows[0][6]), /Finding: Not automated/);
  assert.deepEqual(rows[1].slice(0, 4), ["PT-1", "", "", "Compliant"]);
  assert.equal(rows[1][6], "Compliant per RAMP assessment.");
});

test("XLSX package: parts present, text escaped, control characters dropped, no formulas", () => {
  const buf = xlsx([{ name: "POA&M", rows: [["A", "B"], ["x < y & z", 3], ["=SUM(A1)", "bad\u0001char"]] }, { name: "Notes", rows: [["n"]] }]);
  const parts = Object.fromEntries(unzipEntries(buf, /./).map((e) => [e.name, e.data.toString("utf8")]));
  for (const p of ["[Content_Types].xml", ".rels", "workbook.xml", "workbook.xml.rels", "styles.xml", "sheet1.xml", "sheet2.xml", "core.xml"]) assert.ok(parts[p], `${p} present`);
  assert.match(parts["workbook.xml"], /<sheet name="POA&amp;M" sheetId="1"/);
  assert.match(parts["sheet1.xml"], /x &lt; y &amp; z/);
  assert.match(parts["sheet1.xml"], /<c r="B2" s="3"><v>3<\/v><\/c>/);
  assert.match(parts["sheet1.xml"], /t="inlineStr"><is><t xml:space="preserve">=SUM\(A1\)<\/t>/, "formula text stays a string");
  assert.ok(!parts["sheet1.xml"].includes("<f>"));
  assert.match(parts["sheet1.xml"], /badchar/);
  assert.match(parts["sheet1.xml"], /<autoFilter ref="A1:B3"\/>/);
});

test("XLSX marking: in every sheet's printed header and footer, cells unchanged", () => {
  const plain = xlsx([{ name: "A", rows: [["h"], ["v"]] }, { name: "B", rows: [["n"]] }]);
  const marked = xlsx([{ name: "A", rows: [["h"], ["v"]] }, { name: "B", rows: [["n"]] }], new Date(), "CUI & PROPIN");
  const parts = (b: Buffer) => Object.fromEntries(unzipEntries(b, /sheet\d\.xml$/).map((e) => [e.name, e.data.toString("utf8")]));
  const p = parts(plain), m = parts(marked);
  for (const s of ["sheet1.xml", "sheet2.xml"]) {
    assert.ok(!p[s].includes("headerFooter"), "no marking when none is set");
    assert.match(m[s], /<oddHeader>&amp;CCUI &amp;&amp; PROPIN<\/oddHeader><oddFooter>&amp;CCUI &amp;&amp; PROPIN<\/oddFooter>/);
    assert.equal(m[s].replace(/<headerFooter>.*<\/headerFooter>/, ""), p[s], "cells are the same");
  }
});

test("risk acceptance expiry: the requested expiration date column, and a warning when none is recorded", () => {
  const ra = { ...base, id: 8, status: "Risk Accepted", risk_acceptance: "AO accepted.", scheduled_completion: null, milestones: [] };
  const { cols, rows } = poamRows([{ ...ra, acceptance_expires: "2027-06-30" }, { ...base, acceptance_expires: "2027-06-30" }], { branch: "navy", org: "Org", systemTag: "DMA" });
  const c = cols.indexOf("POA&M Requested Risk Accepted Expiration Date");
  assert.ok(c >= 0);
  assert.equal(rows[0][c], "06/30/2027");
  assert.equal(rows[1][c], "", "only for risk-accepted items");
  assert.match(poamIssues(ra, "Org").map((i) => i.message).join(), /No risk acceptance expiry is recorded/);
  assert.doesNotMatch(poamIssues({ ...ra, acceptance_expires: "2027-06-30" }, "Org").map((i) => i.message).join(), /No risk acceptance expiry/);
});
