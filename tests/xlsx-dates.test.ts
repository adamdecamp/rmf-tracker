import { test } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../src/lib/zip.ts";
import { readXlsx, serialDate, isDateFormat } from "../src/lib/xlsx-read-core.ts";

// A workbook as Excel writes it: dates are numbers whose cell style has a date format.
function book(date1904: boolean) {
  const files = [
    { name: "xl/workbook.xml", data: `<workbook><workbookPr${date1904 ? ' date1904="1"' : ""}/><sheets><sheet name="POA&amp;M" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: `<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="[Red]0.00"/></numFmts>
      <cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165"/></cellXfs></styleSheet>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Due</t></is></c><c r="B1" t="inlineStr"><is><t>Done</t></is></c><c r="C1" t="inlineStr"><is><t>Count</t></is></c><c r="D1" t="inlineStr"><is><t>Cost</t></is></c></row>
      <row r="2"><c r="A2" s="1"><v>${date1904 ? 44560 : 46022}</v></c><c r="B2" s="2"><v>${date1904 ? 44561.75 : 46023.75}</v></c><c r="C2" s="0"><v>46022</v></c><c r="D2" s="3"><v>46022</v></c></row>
    </sheetData></worksheet>` },
  ];
  return zip(files);
}

test("date cells read as dates, in either of Excel's date systems", () => {
  for (const d1904 of [false, true]) {
    const [s] = readXlsx(book(d1904));
    assert.deepEqual(s.rows[1], ["2025-12-31", "2026-01-01", "46022", "46022"], d1904 ? "1904 date system" : "1900 date system");
  }
});

test("serial days and date formats", () => {
  assert.equal(serialDate(46022), "2025-12-31");
  assert.equal(serialDate(44560, true), "2025-12-31", "1,462 days later in the 1904 system");
  assert.equal(serialDate(0.5), null, "a time of day alone is not a date");
  assert.equal(serialDate(Number.NaN), null);
  assert.ok(isDateFormat("d-mmm-yy"));
  assert.ok(isDateFormat("[$-409]mmmm d, yyyy;@"));
  assert.ok(!isDateFormat("[Red]0.00"), "the d in [Red] is not a day");
  assert.ok(!isDateFormat('0.0 "days"'), "quoted text is not a format");
  assert.ok(!isDateFormat("h:mm"));
});
