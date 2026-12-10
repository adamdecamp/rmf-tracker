import { test } from "node:test";
import assert from "node:assert/strict";
import { xlsx } from "../src/lib/xlsx.ts";
import { readXlsx, cellDate } from "../src/lib/xlsx-read-core.ts";
import { poamsFromWorkbook, controlsFromWorkbook, apRowsFromWorkbook, detectKind } from "../src/lib/emass-file-core.ts";
import { unixDate } from "../src/lib/emass-api-core.ts";
import { apMapFromRows } from "../src/lib/emass-api-core.ts";

test("read an .xlsx written by the app's own writer", () => {
  const book = readXlsx(xlsx([{ name: "First", rows: [["A", "B & C", 3], ["", "x"]] }, { name: "Second", rows: [["only"]] }]));
  assert.deepEqual(book.map((s) => s.name), ["First", "Second"]);
  assert.deepEqual(book[0].rows, [["A", "B & C", "3"], ["", "x"]]);
  assert.throws(() => readXlsx(Buffer.from("not a zip")), /Not a ZIP/);
});

test("dates in cells", () => {
  assert.equal(cellDate("46022"), "2025-12-31", "Excel serial");
  assert.equal(cellDate("12/31/2026"), "2026-12-31");
  assert.equal(cellDate("2026-12-31T00:00:00"), "2026-12-31");
  assert.equal(cellDate(""), null);
  assert.equal(cellDate("TBD"), null);
});

test("POA&M export with title rows and one row per milestone", () => {
  const rows = [
    ["Plan of Action and Milestones (POA&M)"], ["System: Demo"], [],
    ["POA&M Item ID", "Control Vulnerability Description", "Controls / APs", "Office/Org", "Resources Required", "Scheduled Completion Date", "Milestone with Completion Dates", "Milestone Scheduled Completion Date", "Status", "Raw Severity", "Comments"],
    ["60001", "DNS allows zone transfer\nAffected: dns01", "SC-20.1", "Enterprise Services", "8 hours", "46053", "Restrict transfers", "46022", "Ongoing", "Moderate", ""],
    ["", "", "", "", "", "", "Verify by rescan", "01/20/2026", "", "", ""],
    ["60002", "Legacy syslog", "AU-9", "Ops", "None", "", "", "", "Risk Accepted", "Low", "AO accepted"],
  ];
  const book = readXlsx(xlsx([{ name: "POA&M", rows }]));
  assert.equal(detectKind(book), "poam");
  const r = poamsFromWorkbook(book);
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.equal(r.items.length, 2);
  const [a, b] = r.items;
  assert.deepEqual([a.displayPoamId, a.controlAcronym, a.status, a.severity, a.scheduledCompletionDate, a.pocOrganization], [60001, "SC-20", "Ongoing", "Moderate", unixDate("2026-01-31"), "Enterprise Services"]);
  assert.deepEqual(a.milestones.map((m) => m.description), ["Restrict transfers", "Verify by rescan"]);
  assert.equal(a.milestones[1].scheduledCompletionDate, unixDate("2026-01-20"));
  assert.deepEqual([b.displayPoamId, b.status, b.comments, b.milestones.length], [60002, "Risk Accepted", "AO accepted", 0]);
  assert.match((poamsFromWorkbook([{ name: "x", rows: [["Name", "Value"]] }]) as { error: string }).error, /No POA&M table/);
});

test("POA&M export that repeats the item columns on each milestone row", () => {
  const head = ["POA&M Item ID", "Vulnerability Description", "Controls / APs", "Milestone with Completion Dates", "Milestone Scheduled Completion Date", "Status"];
  const book = readXlsx(xlsx([{ name: "POA&M", rows: [head,
    ["60001", "DNS allows zone transfer", "SC-20", "Restrict transfers", "01/10/2026", "Ongoing"],
    ["60001", "DNS allows zone transfer", "SC-20", "Verify by rescan", "01/20/2026", "Ongoing"],
    ["60002", "DNS allows zone transfer", "SC-20", "Second host", "02/01/2026", "Ongoing"],
    ["", "Legacy syslog", "AU-9", "", "", "Ongoing"],
    ["", "Weak ciphers", "SC-8", "", "", "Ongoing"],
  ] }]));
  const r = poamsFromWorkbook(book);
  if ("error" in r) throw new Error(r.error);
  assert.deepEqual(r.items.map((i) => [i.displayPoamId ?? null, i.vulnerabilityDescription, i.milestones.map((m) => m.description)]), [
    [60001, "DNS allows zone transfer", ["Restrict transfers", "Verify by rescan"]],
    [60002, "DNS allows zone transfer", ["Second host"]],
    [null, "Legacy syslog", []],
    [null, "Weak ciphers", []],
  ]);
});

test("control export collapses AP rows", () => {
  const rows = [
    ["Control Information Export"],
    ["Acronym", "AP Acronym", "Implementation Status", "Security Control Designation", "Estimated Completion Date", "Responsible Entities", "Implementation Narrative", "N/A Justification"],
    ["AC-2", "AC-2.1", "Implemented", "Hybrid", "05/01/2025", "Identity team", "Directory accounts.", ""],
    ["AC-2", "AC-2.2", "Implemented", "Hybrid", "05/01/2025", "Identity team", "Directory accounts.", ""],
    ["AC-18", "AC-18.1", "Not Applicable", "System-Specific", "", "ISSO", "", "No wireless."],
  ];
  const book = readXlsx(xlsx([{ name: "Controls", rows }]));
  assert.equal(detectKind(book), "controls");
  const r = controlsFromWorkbook(book);
  if ("error" in r) throw new Error(r.error);
  assert.deepEqual(r.controls.map((c) => [c.acronym, c.implementationStatus, c.controlDesignation, c.naJustification]), [["AC-2", "Implemented", "Hybrid", ""], ["AC-18", "Not Applicable", "System-Specific", "No wireless."]]);
  assert.equal(r.controls[0].estimatedCompletionDate, unixDate("2025-05-01"));
});

test("test result export as an AP map", () => {
  const book = readXlsx(xlsx([{ name: "Test Results", rows: [["Exported 2026"], ["Control Acronym", "CCI", "AP Acronym", "Compliance Status"], ["AC-2", "000015", "AC-2.1", "Compliant"], ["AC-2", "CCI-000016", "AC-2.2", ""]] }]));
  assert.equal(detectKind(book), "ap");
  assert.deepEqual(apMapFromRows(apRowsFromWorkbook(book)!).pairs, [["CCI-000015", "AC-2.1"], ["CCI-000016", "AC-2.2"]]);
});

test("Excel-style workbook: shared strings, rich text, empty cells", async () => {
  const { zip } = await import("../src/lib/zip.ts");
  const files = [
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "xl/workbook.xml", data: `<workbook xmlns:r="r"><sheets><sheet name="POA&amp;M" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/></Relationships>` },
    { name: "xl/sharedStrings.xml", data: `<sst><si><t>Status</t></si><si><r><t>Control </t></r><r><rPr><b/></rPr><t xml:space="preserve">Vulnerability Description</t></r></si><si><t>Ongoing</t></si><si><t>Weak &lt;ciphers&gt;</t></si></sst>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" s="2"/><c r="C1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="C2" t="s"><v>2</v></c><c r="D2" t="b"><v>1</v></c></row></sheetData></worksheet>` },
  ];
  const book = readXlsx(zip(files));
  assert.deepEqual(book[0].name, "POA&M");
  assert.deepEqual(book[0].rows, [["Control Vulnerability Description", "", "Status"], ["Weak <ciphers>", "", "Ongoing", "TRUE"]]);
  const r = poamsFromWorkbook(book);
  if ("error" in r) throw new Error(r.error);
  assert.deepEqual([r.items[0].vulnerabilityDescription, r.items[0].status], ["Weak <ciphers>", "Ongoing"]);
});


import { zip } from "../src/lib/zip.ts";
test("rich-text cells: empty runs (<t/>) don't swallow formatting markup; phonetic guides aren't text", () => {
  const wb = '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const rels = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
  const ss = '<sst><si><r><t/></r><r><rPr><b val="true"/></rPr><t>Ex1</t></r><r><rPr><sz val="11"/></rPr><t xml:space="preserve">: Share &amp; tell</t></r></si>'
    + '<si><t>東京</t><rPh sb="0" eb="2"><t>TOKYO</t></rPh></si></sst>';
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><r><t/></r><r><t>inline</t></r></is></c></row></sheetData></worksheet>';
  const book = readXlsx(zip([{ name: "xl/workbook.xml", data: wb }, { name: "xl/_rels/workbook.xml.rels", data: rels }, { name: "xl/sharedStrings.xml", data: ss }, { name: "xl/worksheets/sheet1.xml", data: sheet }]));
  assert.deepEqual(book[0].rows[0], ["Ex1: Share & tell", "東京", "inline"]);
});
