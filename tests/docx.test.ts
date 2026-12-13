// Word copies of the printable reports: which pages may be exported, what is accepted from the browser, and the XML.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { wordPage, WORD_REPORTS, parseWordDoc, bodyXml, docxFiles, columnWidths, wordFileName, WORD_MAX_CHARS } from "../src/lib/docx-core.ts";

test("every system report can be exported as Word, and nothing else", () => {
  const dir = path.join(import.meta.dirname, "../src/app/(app)/systems/[id]/reports");
  const folders = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  assert.deepEqual([...WORD_REPORTS].sort(), folders);
  assert.deepEqual(wordPage("/systems/12/reports/ssp"), { systemId: 12, doc: "ssp" });
  assert.deepEqual(wordPage("/systems/12/frameworks/ssp/print"), { systemId: 12, doc: "ssp-800-171" });
  for (const p of ["/systems/12/reports", "/systems/12/reports/nope", "/systems/0/reports/ssp", "/systems/12/controls", "/x/systems/12/reports/ssp", "/systems/12/reports/ssp/../poam"]) assert.equal(wordPage(p), null, p);
});

test("the document from the browser: only headings, paragraphs and tables, with their text and emphasis", () => {
  const ok = parseWordDoc({ title: " SSP\u0007 ", blocks: [
    { k: "title", runs: [{ t: "Plan", b: true, color: "red" }] },
    { k: "h", level: 2, runs: [{ t: "Roles" }] },
    { k: "p", runs: [{ t: "a\u0000b", i: true, mono: "yes" }], bullet: true },
    { k: "table", rows: [{ head: true, cells: [[{ t: "A" }], [{ t: "B" }]] }, { cells: [[{ t: "1" }], []] }] },
    { k: "table", rows: [] },
  ] });
  assert.ok(ok.problem === null);
  assert.deepEqual(ok.doc, { title: "SSP", blocks: [
    { k: "title", runs: [{ t: "Plan", b: true }] }, { k: "h", level: 2, runs: [{ t: "Roles" }] }, { k: "p", runs: [{ t: "ab", i: true }], bullet: true },
    { k: "table", rows: [{ head: true, cells: [[{ t: "A" }], [{ t: "B" }]] }, { cells: [[{ t: "1" }], []] }] },
  ] }, "unknown fields dropped, characters XML can't hold removed, an empty table left out");
  const bad = [null, {}, { blocks: [] }, { blocks: [{ k: "img", src: "x" }] }, { blocks: [{ k: "h", level: 4, runs: [] }] }, { blocks: [{ k: "p", runs: [{ t: 1 }] }] },
    { blocks: [{ k: "table", rows: [{ cells: [] }] }] }, { blocks: [{ k: "table", rows: [{ cells: Array(41).fill([]) }] }] }];
  for (const b of bad) assert.notEqual(parseWordDoc(b).problem, null, JSON.stringify(b));
  assert.match(String(parseWordDoc({ blocks: [{ k: "p", runs: [{ t: "x".repeat(WORD_MAX_CHARS + 1) }] }] }).problem), /too long to export as Word/);
  assert.equal(parseWordDoc({ blocks: [{ k: "p", runs: [] }] }).doc?.title, "Report");
  const sur = parseWordDoc({ blocks: [{ k: "p", runs: [{ t: "\uD800x\uDC00y\uD83D\uDE00\uFFFE\tz\n" }] }] });
  assert.deepEqual(sur.doc?.blocks[0], { k: "p", runs: [{ t: "xy\uD83D\uDE00\tz\n" }] }, "lone surrogates go, a pair stays");
});

test("the XML escapes text, keeps line breaks and tabs, and styles headings and tables", () => {
  const x = bodyXml({ title: "T", blocks: [
    { k: "title", runs: [{ t: "A & B <C>" }] }, { k: "h", level: 1, runs: [{ t: "1. Roles" }] },
    { k: "p", runs: [{ t: "line one\nline\ttwo", mono: true }, { t: "after", br: true, b: true }] },
    { k: "table", rows: [{ head: true, cells: [[{ t: "Name" }], [{ t: "Value" }]] }, { cells: [[{ t: "Spans" }]] }] },
  ] });
  assert.match(x, /<w:pStyle w:val="Title"\/><\/w:pPr><w:r><w:t xml:space="preserve">A &amp; B &lt;C&gt;<\/w:t>/);
  assert.match(x, /<w:pStyle w:val="Heading1"\/>/);
  assert.match(x, /Consolas.*line one<\/w:t><w:br\/><w:t xml:space="preserve">line<\/w:t><w:tab\/><w:t xml:space="preserve">two/);
  assert.match(x, /<w:rPr><w:b\/><\/w:rPr><w:br\/><w:t xml:space="preserve">after/);
  assert.match(x, /<w:tblHeader\/>/);
  assert.match(x, /<w:gridSpan w:val="2"\/>/, "a short row spans the rest");
  assert.ok(!/[\u0000-\u0008]/.test(x));
});

test("columns are shared by what they hold", () => {
  const w = columnWidths([{ cells: [[{ t: "1" }], [{ t: "A long weakness description that goes on" }], [{ t: "Open" }]] }], 3, 10000);
  assert.ok(w[1] > w[2] && w[2] > w[0], JSON.stringify(w));
  assert.ok(w.reduce((a, b) => a + b, 0) <= 10000);
});

test("the package has the marking at the top and bottom of every page, and a page number", () => {
  const files = docxFiles({ title: "System Security Plan", blocks: [{ k: "p", runs: [{ t: "x" }] }] }, { marking: "UNCLASSIFIED // TEST", when: new Date("2026-12-13T10:00:00Z"), author: "Org & Co", landscape: true });
  const f = (n: string) => files.find((x) => x.name === n)!.data;
  assert.deepEqual(files.map((x) => x.name).sort(), ["[Content_Types].xml", "_rels/.rels", "docProps/core.xml", "word/_rels/document.xml.rels", "word/document.xml", "word/footer1.xml", "word/header1.xml", "word/styles.xml"]);
  assert.match(f("word/header1.xml"), /UNCLASSIFIED \/\/ TEST/);
  assert.match(f("word/footer1.xml"), /UNCLASSIFIED \/\/ TEST.*PAGE/);
  assert.match(f("word/document.xml"), /w:orient="landscape"/);
  assert.match(f("docProps/core.xml"), /<dc:creator>Org &amp; Co<\/dc:creator>.*2026-12-13T10:00:00Z/);
  assert.equal(wordFileName("My System / 2", "poam", new Date("2026-12-13T10:00:00Z")), "My_System_2_poam_2026-12-13.docx");
});
