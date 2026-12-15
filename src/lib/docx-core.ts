// Word (.docx) copies of the printable reports (SSP, SAR, POA&M and the others), for editing in Word. Pure: it reads the
// document the browser sends (the report as the person sees it, reduced to headings, paragraphs and tables), checks it,
// and writes the parts of an Office Open XML package (ECMA-376). zip.ts packs them. No dependencies.

/** A run of text. `br` is a line break before the text. */
import { isOneOf } from "./guards-core.ts";

export type Run = { t: string; b?: boolean; i?: boolean; mono?: boolean; br?: boolean };
export type Block =
  | { k: "title"; runs: Run[] }
  | { k: "h"; level: 1 | 2 | 3; runs: Run[] }
  | { k: "p"; runs: Run[]; bullet?: boolean }
  | { k: "table"; rows: { head?: boolean; cells: Run[][] }[] };
export type WordDoc = { title: string; blocks: Block[] };

export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const WORD_MAX_CHARS = 8_000_000;
const MAX_BLOCKS = 100_000, MAX_COLS = 40, MAX_RUNS = 400;

/**
 * The reports that can be downloaded as Word, by the page they are on: a system's reports (the folder names under
 * /systems/{id}/reports) and its SP 800-171 plan. Returns the system and a short name for the file, or null.
 */
export const WORD_REPORTS = ["accreditation", "authorization", "categorization", "cp", "cpo", "iec", "isa", "ocr", "pia", "poam", "rar", "sap", "sar", "scn", "sdr", "sia", "ssp"] as const;
export function wordPage(path: string): { systemId: number; doc: string } | null {
  const m = /^\/systems\/([1-9]\d{0,8})\/(?:reports\/([a-z]+)|frameworks\/ssp\/print)\/?$/.exec(path);
  if (!m) return null;
  if (m[2] && !isOneOf(WORD_REPORTS, m[2])) return null;
  return { systemId: Number(m[1]), doc: m[2] ?? "ssp-800-171" };
}

// Characters XML 1.0 does not allow, and lone surrogates.
/** Drops what XML 1.0 can't hold: control characters other than tab and line breaks, U+FFFE and U+FFFF, lone surrogates. */
function clean(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const n = s.charCodeAt(i + 1); if (n >= 0xdc00 && n <= 0xdfff) { out += s.slice(i, i + 2); i++; } continue; }
    if ((c >= 0xdc00 && c <= 0xdfff) || c === 0xfffe || c === 0xffff || (c < 0x20 && c !== 9 && c !== 10 && c !== 13)) continue;
    out += s[i];
  }
  return out;
}
const esc = (s: string) => clean(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Reads the document the browser sent, or says what is wrong with it. Nothing outside the shapes above is kept. */
export function parseWordDoc(raw: unknown): { doc: WordDoc; problem: null } | { doc: null; problem: string } {
  const bad = (problem: string) => ({ doc: null, problem }) as const;
  if (!raw || typeof raw !== "object") return bad("Nothing to export.");
  const o = raw as { title?: unknown; blocks?: unknown };
  if (!Array.isArray(o.blocks) || !o.blocks.length) return bad("Nothing to export.");
  if (o.blocks.length > MAX_BLOCKS) return bad("The report is too long to export as Word. Filter it, or print it to PDF.");
  let chars = 0;
  const runs = (v: unknown): Run[] | null => {
    if (!Array.isArray(v) || v.length > MAX_RUNS) return null;
    const out: Run[] = [];
    for (const r of v) {
      if (!r || typeof r !== "object" || typeof (r as Run).t !== "string") return null;
      const x = r as Run, t = clean(x.t);
      chars += t.length;
      out.push({ t, ...(x.b === true && { b: true }), ...(x.i === true && { i: true }), ...(x.mono === true && { mono: true }), ...(x.br === true && { br: true }) });
    }
    return out;
  };
  const blocks: Block[] = [];
  for (const b of o.blocks as unknown[]) {
    const k = b && typeof b === "object" ? (b as { k?: unknown }).k : undefined;
    if (k === "title" || k === "p" || k === "h") {
      const r = runs((b as { runs?: unknown }).runs);
      if (!r) return bad("The report could not be read for export.");
      if (k === "h") {
        const level = (b as { level?: unknown }).level;
        if (level !== 1 && level !== 2 && level !== 3) return bad("The report could not be read for export.");
        blocks.push({ k, level, runs: r });
      } else blocks.push(k === "p" && (b as { bullet?: unknown }).bullet === true ? { k, runs: r, bullet: true } : { k, runs: r });
    } else if (k === "table") {
      const rows = (b as { rows?: unknown }).rows;
      if (!Array.isArray(rows) || rows.length > MAX_BLOCKS) return bad("The report could not be read for export.");
      const out: { head?: boolean; cells: Run[][] }[] = [];
      for (const row of rows) {
        const cells = row && typeof row === "object" ? (row as { cells?: unknown }).cells : undefined;
        if (!Array.isArray(cells) || !cells.length || cells.length > MAX_COLS) return bad("The report could not be read for export.");
        const cs: Run[][] = [];
        for (const c of cells) { const r = runs(c); if (!r) return bad("The report could not be read for export."); cs.push(r); }
        out.push((row as { head?: unknown }).head === true ? { head: true, cells: cs } : { cells: cs });
      }
      if (out.length) blocks.push({ k, rows: out });
    } else return bad("The report could not be read for export.");
    if (chars > WORD_MAX_CHARS) return bad("The report is too long to export as Word. Filter it, or print it to PDF.");
  }
  const title = typeof o.title === "string" ? clean(o.title).trim().slice(0, 200) : "";
  return { doc: { title: title || "Report", blocks }, problem: null };
}

/** A run, with tabs and line breaks inside its text kept. */
function runXml(r: Run, extra = ""): string {
  const pr = `${r.b ? "<w:b/>" : ""}${r.i ? "<w:i/>" : ""}${r.mono ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ""}${extra}`;
  const parts = r.t.split("\n").map((line) => line.split("\t").map((s) => (s ? `<w:t xml:space="preserve">${esc(s)}</w:t>` : "")).join("<w:tab/>"));
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}${r.br ? "<w:br/>" : ""}${parts.join("<w:br/>")}</w:r>`;
}
const para = (runs: Run[], style = "", extra = "", rExtra = "") => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>` : ""}${runs.map((r) => runXml(r, rExtra)).join("")}</w:p>`;

/**
 * Column widths in twentieths of a point, sharing `width` by how much each column holds: its longest line, between a
 * short label's width and a long paragraph's (exported for tests).
 */
export function columnWidths(rows: { cells: Run[][] }[], cols: number, width: number): number[] {
  const need = Array.from({ length: cols }, (_, i) => {
    let most = 3;
    for (const r of rows) {
      if (r.cells.length !== cols) continue; // a spanning row says nothing about one column
      const text = (r.cells[i] ?? []).map((x) => (x.br ? "\n" : "") + x.t).join("");
      for (const line of text.split("\n")) most = Math.max(most, Math.min(line.length, 60));
    }
    return Math.sqrt(most);
  });
  const sum = need.reduce((a, b) => a + b, 0);
  return need.map((n) => Math.floor((width * n) / sum));
}

function tableXml(rows: { head?: boolean; cells: Run[][] }[], width: number): string {
  const cols = Math.max(...rows.map((r) => r.cells.length));
  const ws = columnWidths(rows, cols, width);
  const grid = `<w:tblGrid>${ws.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
  const body = rows.map((r) => {
    // A short row (a heading cell spanning the rest) spans its last cell over the missing columns.
    const cells = r.cells.map((c, i) => {
      const span = i === r.cells.length - 1 && r.cells.length < cols ? `<w:gridSpan w:val="${cols - r.cells.length + 1}"/>` : "";
      const cw = i === r.cells.length - 1 ? ws.slice(i).reduce((x, y) => x + y, 0) : ws[i];
      return `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/>${span}${r.head ? '<w:shd w:val="clear" w:color="auto" w:fill="E7ECF3"/>' : ""}</w:tcPr>${para(c.length ? c : [{ t: "" }], "TableText", "", r.head ? "<w:b/>" : "")}</w:tc>`;
    }).join("");
    return `<w:tr>${r.head ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells}</w:tr>`;
  }).join("");
  return `<w:tbl><w:tblPr><w:tblStyle w:val="ReportTable"/><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>${grid}${body}</w:tbl><w:p/>`;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const STYLES = `${XML}<w:styles ${NS}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:b/><w:color w:val="1B4F8F"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1B4F8F"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:i/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360" w:hanging="240"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Marking"><w:name w:val="Marking"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="table" w:styleId="ReportTable"><w:name w:val="Report Table"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="A6B4C8"/><w:left w:val="single" w:sz="4" w:space="0" w:color="A6B4C8"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="A6B4C8"/><w:right w:val="single" w:sz="4" w:space="0" w:color="A6B4C8"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="A6B4C8"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="A6B4C8"/></w:tblBorders><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

/** The page header and footer: the classification marking, and the page number in the footer. */
const marked = (tag: "hdr" | "ftr", marking: string, page: boolean) =>
  `${XML}<w:${tag} ${NS}>${marking ? para([{ t: marking }], "Marking") : ""}${page ? `<w:p><w:pPr><w:pStyle w:val="Marking"/></w:pPr><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p>` : ""}${!marking && !page ? "<w:p/>" : ""}</w:${tag}>`;

/** The document's body XML (exported for tests). */
export function bodyXml(doc: WordDoc, width = 10080): string {
  return doc.blocks.map((b) => {
    if (b.k === "title") return para(b.runs, "Title");
    if (b.k === "h") return para(b.runs, `Heading${b.level}`);
    if (b.k === "p") return b.bullet ? para([{ t: "• " }, ...b.runs], "ListBullet") : para(b.runs);
    return tableXml(b.rows, width);
  }).join("");
}

/**
 * The files of the .docx package. `marking` is the classification banner, at the top and bottom of every page;
 * `landscape` turns the pages for wide tables (the POA&M).
 */
export function docxFiles(doc: WordDoc, opts: { marking: string; when: Date; author?: string; landscape?: boolean }): { name: string; data: string }[] {
  const { marking, when } = opts;
  const [w, h] = opts.landscape ? [15840, 12240] : [12240, 15840];
  const sect = `<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="${w}" w:h="${h}"${opts.landscape ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  const iso = when.toISOString().replace(/\.\d+Z$/, "Z");
  return [
    { name: "[Content_Types].xml", data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: "_rels/.rels", data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: "docProps/core.xml", data: `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title)}</dc:title><dc:creator>${esc(opts.author || "RAMP")}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>` },
    { name: "word/_rels/document.xml.rels", data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>` },
    { name: "word/styles.xml", data: STYLES },
    { name: "word/header1.xml", data: marked("hdr", marking, false) },
    { name: "word/footer1.xml", data: marked("ftr", marking, true) },
    { name: "word/document.xml", data: `${XML}<w:document ${NS}><w:body>${bodyXml(doc, w - 2160)}${sect}</w:body></w:document>` },
  ];
}

/** The file name: the system's acronym or name, the report and the date. */
export const wordFileName = (system: string, doc: string, when: Date) => `${system.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "system"}_${doc}_${when.toISOString().slice(0, 10)}.docx`;
