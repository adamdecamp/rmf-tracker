import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, sniffDelimiter, readTable, hasColumns, bannerCsv, csv } from "../src/lib/table-core.ts";
import { xlsx } from "../src/lib/xlsx.ts";
import { ppsFromRows } from "../src/lib/ppsm-core.ts";
import { inventoryFromRows } from "../src/lib/inventory-core.ts";

test("CSV and TSV parsing", () => {
  assert.deepEqual(parseCsv('﻿a,"b, c","d ""q"""\r\n\r\n1,"two\nlines",3\n'), [["a", "b, c", 'd "q"'], ["1", "two\nlines", "3"]]);
  assert.deepEqual(parseCsv("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});

test("tables from CSV skip title rows", () => {
  const csv = Buffer.from("PPSM registry export\nGenerated 2026\nPort,Protocol,Service\n443,TCP,HTTPS\n");
  const t = readTable("ppsm.csv", csv, hasColumns(/^port/i, /^protocol/i));
  assert.deepEqual(t.rows[0], ["Port", "Protocol", "Service"]);
  assert.equal(ppsFromRows(t.rows).entries.length, 1);
  assert.deepEqual(readTable("x.csv", Buffer.from("a,b\n1,2"), hasColumns(/^zzz$/)).rows[0], ["a", "b"], "no header match: rows as they are");
  assert.throws(() => readTable("x.xls", Buffer.from(""), () => true), /\.xlsx/);
});

test("a TSV under a title row is still read as TSV", () => {
  // The title line has no tab, and a free-text cell has a comma: neither may turn the table into one column.
  const tsv = Buffer.from("PPSM registry export, December\nPort\tProtocol\tService\n443\tTCP\tHTTPS, web\n22\tTCP\tSSH\n");
  const t = readTable("ppsm.tsv", tsv, hasColumns(/^port/i, /^protocol/i));
  assert.deepEqual(t.rows[0], ["Port", "Protocol", "Service"]);
  assert.deepEqual(t.rows[1], ["443", "TCP", "HTTPS, web"]);
  assert.equal(ppsFromRows(t.rows).entries.length, 2);
  assert.equal(sniffDelimiter("CUI\nName,IP\nweb1,10.0.0.1\n"), ",", "a banner line above a CSV");
  assert.equal(sniffDelimiter('"Name, full"\tIP\nweb1\t10.0.0.1'), "\t", "commas inside quotes don't count");
  assert.equal(sniffDelimiter("just one column\nno delimiters"), ",");
});

test("tables from a workbook: the sheet with the header, from the header row", () => {
  const book = xlsx([
    { name: "Cover", rows: [["Hardware and software list"], ["Prepared by the ISSO"]] },
    { name: "Hardware", rows: [["System: DMA"], [], ["Asset Name", "Manufacturer", "Model Number", "OS/IOS/FW Version"], ["web01", "Dell", "R750", "Windows Server 2022"], ["fw01", "Palo Alto", "PA-3220", "PAN-OS 10.2"]] },
  ]);
  const t = readTable("baseline.xlsx", book, hasColumns(/^asset name|^hostname|^software name/i));
  assert.equal(t.sheet, "Hardware");
  const inv = inventoryFromRows(t.rows);
  assert.deepEqual(inv.comps.map((c) => [c.name, c.vendor, c.model, c.os]), [["web01", "Dell", "R750", "Windows Server 2022"], ["fw01", "Palo Alto", "PA-3220", "PAN-OS 10.2"]]);
});

test("cells this app's CSV exports guarded against formulas come back as they were", () => {
  const body = Buffer.from("Name,Notes\r\n'=SUM(1),'- fan replaced\r\nweb01,O'Brien's note\r\n");
  const { rows } = readTable("log.csv", body, hasColumns(/^name$/i));
  assert.deepEqual(rows, [["Name", "Notes"], ["=SUM(1)", "- fan replaced"], ["web01", "O'Brien's note"]]);
});

test("a banner line keeps the byte-order mark at the very start, and the file reads back", () => {
  const body = "﻿Username,Name\r\nissm.test,Zoë Test\r\n";
  const out = bannerCsv("CUI", body);
  assert.ok(out.startsWith("﻿CUI\r\nUsername,"), "the mark comes first, once");
  assert.equal(out.split("﻿").length, 2, "no second mark after the banner");
  assert.ok(bannerCsv('CUI, "FOUO"', body).startsWith('﻿"CUI, ""FOUO"""\r\n'), "a banner with a comma or quote is quoted");
  assert.equal(bannerCsv("", body), body, "no banner: unchanged");
  const { rows } = readTable("x.csv", Buffer.from(out, "utf8"), hasColumns(/^username$/i));
  assert.deepEqual(rows, [["Username", "Name"], ["issm.test", "Zoë Test"]]);
});

test("csv: formulas are neutralized, plain numbers (negative ones too) stay numbers", () => {
  const [, line] = csv([["a", "b", "c", "d", "e", "f"], ["=SUM(A1)", "-3", -12, "+1 555 0100", "@x", "-3 days"]]).replace(/^﻿/, "").split("\r\n");
  assert.deepEqual(parseCsv(line)[0], ["'=SUM(A1)", "-3", "-12", "'+1 555 0100", "'@x", "'-3 days"]);
  assert.ok(csv([["x"]]).startsWith("﻿"), "byte-order mark for Excel");
  const [, back] = readTable("t.csv", Buffer.from(csv([["Name"], ["=HYPERLINK(1)"]])), (r) => r[0] === "Name").rows;
  assert.equal(back[0], "=HYPERLINK(1)", "an import takes the apostrophe off again");
});
