// Spreadsheet uploads: CSV, TSV or .xlsx, returned as rows starting at the header row. Pure.
import { readXlsx } from "./xlsx-read-core.ts";

/**
 * Tab or comma: whichever more of the first 30 non-blank lines use more of (quoted text aside). A title or banner line
 * above the table has neither, so it no longer decides; one line used to, and a TSV under a title row read as one column.
 */
export function sniffDelimiter(text: string): "\t" | "," {
  let tabs = 0, commas = 0;
  for (const line of text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30)) {
    const bare = line.replace(/"[^"]*"/g, "");
    const t = bare.split("\t").length - 1, c = bare.split(",").length - 1;
    if (t > c) tabs++; else if (c > t) commas++;
  }
  return tabs > commas ? "\t" : ",";
}

/** CSV or TSV (detected from the first lines), with quoted cells, embedded newlines and a BOM. Blank rows are dropped. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const out: string[][] = []; let row: string[] = [], cell = "", q = false;
  const delim = sniffDelimiter(text);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim()));
}

export const TABLE_EXT = /\.(csv|tsv|txt|xlsx)$/i;

/** A cell without the apostrophe this app's CSV exports put before values a spreadsheet would run as formulas. */
const unguard = (c: string) => (c && /^'[=+\-@\t\r]/.test(c) ? c.slice(1) : c);
const unguardRows = (rows: string[][]) => rows.map((r) => r.map((c) => unguard(c ?? "")));
export const TABLE_ACCEPT = ".csv,.tsv,.txt,.xlsx";

/**
 * Rows of the uploaded table, starting at its header row (the first of the first 30 rows that `isHeader` accepts, so title
 * rows above a table are skipped). For a workbook, the first sheet with such a header is used.
 */
export function readTable(name: string, data: Buffer, isHeader: (row: string[]) => boolean): { rows: string[][]; sheet?: string | undefined } {
  if (!TABLE_EXT.test(name)) throw new Error("Choose a .csv, .tsv or .xlsx file. Save older .xls workbooks as .xlsx first.");
  const start = (rows: string[][]) => { const i = rows.slice(0, 30).findIndex((r) => r && isHeader(r)); return i < 0 ? -1 : i; };
  if (/\.xlsx$/i.test(name)) {
    const sheets = readXlsx(data);
    for (const sh of sheets) {
      const rows = sh.rows.map((r) => r ?? []).filter((r) => r.some((c) => c && c.trim()));
      const i = start(rows);
      if (i >= 0) return { rows: unguardRows(rows.slice(i)), sheet: sh.name };
    }
    return { rows: unguardRows((sheets[0]?.rows ?? []).filter((r) => r && r.some((c) => c && c.trim()))), sheet: sheets[0]?.name };
  }
  const rows = parseCsv(data.toString("utf8"));
  const i = start(rows);
  return { rows: unguardRows(i > 0 ? rows.slice(i) : rows) };
}

/** True when some cell of the row matches each pattern. */
export const hasColumns = (...res: RegExp[]) => (row: string[]) => res.every((re) => row.some((c) => re.test((c ?? "").trim())));

/**
 * A CSV with the classification banner as its first line. The byte-order mark stays at the very start, where Excel
 * looks for it to read the file as UTF-8; a mark after the banner left Excel reading Windows-1252.
 */
export function bannerCsv(banner: string, body: string): string {
  const text = body.replace(/^\uFEFF/, "");
  if (!banner) return "\uFEFF" + text;
  const cell = /[",\r\n]/.test(banner) ? `"${banner.replace(/"/g, '""')}"` : banner;
  return `\uFEFF${cell}\r\n${text}`;
}

/** Rows as CSV with a byte-order mark, so Excel reads UTF-8. Text a spreadsheet would run as a formula gets a leading apostrophe. */
export function csv(rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    // A leading =, +, -, @, tab or return makes a spreadsheet run the cell as a formula; a plain number is safe as it is.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
