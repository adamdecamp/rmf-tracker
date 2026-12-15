// Reading implementation statements out of an existing system security plan written in Word (.docx), so a team moving
// into RAMP doesn't type them in again (SP 800-37 S-4, I-1). Pure: no database. The server matches what is found to
// the system's controls and offers it through the same preview as copying statements from another system.
//
// Two layouts are understood, and a document may mix them:
// - A table with a control column and a statement column (SCTM-style plans, many agency templates): each row is one
//   control's statement.
// - A control named at the start of a heading or short paragraph ("AC-2 Account Management", "AC-2(1) ...") followed by
//   its text, up to the next control (the FedRAMP SSP template and most narrative plans). Where that section has the
//   FedRAMP-style "What is the solution and how is it implemented?" table, only that table is read, part by part;
//   the "Control Summary Information" table and the copied control requirement are not statements and are left out.
import { unzipEntries } from "./stig-core.ts";
import { parseXml, type XNode } from "./xml-core.ts";
import { parseControlId, type Rev } from "./rev.ts";

export const DOCX_MAX = 40 * 1024 * 1024;
export const STATEMENT_MAX = 20000;

export type Block = { kind: "p"; text: string; style: string } | { kind: "table"; rows: string[][] };

/** The text of a paragraph or cell: every w:t in order, tabs and breaks as space and newline. Deleted (tracked) text is not w:t. */
function textOf(n: XNode): string {
  let out = "";
  const walk = (x: XNode) => {
    if (x.name === "t") { out += x.text; return; }
    if (x.name === "tab") { out += "\t"; return; }
    if (x.name === "br" || x.name === "cr") { out += "\n"; return; }
    if (x.name === "del" || x.name === "instrText" || x.name === "delText") return;
    for (const c of x.children) walk(c);
  };
  walk(n);
  return out.replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").trim();
}

function cellText(tc: XNode): string {
  const parts: string[] = [];
  const walk = (x: XNode) => {
    if (x.name === "p") { const t = textOf(x); if (t) parts.push(t); return; }
    if (x.name === "tcPr") return;
    for (const c of x.children) walk(c);
  };
  walk(tc);
  return parts.join("\n");
}

function tableRows(tbl: XNode): string[][] {
  const rows: string[][] = [];
  const walkRows = (x: XNode) => {
    for (const c of x.children) {
      if (c.name === "tr") {
        const cells: string[] = [];
        const walkCells = (y: XNode) => { for (const d of y.children) { if (d.name === "tc") cells.push(cellText(d)); else if (d.name === "sdt" || d.name === "sdtContent" || d.name === "customXml") walkCells(d); } };
        walkCells(c);
        rows.push(cells);
      } else if (c.name === "sdt" || c.name === "sdtContent" || c.name === "customXml") walkRows(c);
    }
  };
  walkRows(tbl);
  return rows;
}

/** The body of word/document.xml as paragraphs and tables in reading order (content controls opened up). */
export function docxBlocks(buf: Buffer): Block[] {
  let entries: { name: string; data: Buffer }[];
  try { entries = unzipEntries(buf, /^word\/document\.xml$/, DOCX_MAX); } catch { throw new Error("This is not a Word document (.docx). Save it as .docx first; older .doc files are not supported."); }
  const xml = entries[0]?.data.toString("utf8");
  if (!xml) throw new Error("This is not a Word document (.docx). Save it as .docx first; older .doc files are not supported.");
  const root = parseXml(xml);
  const doc = root.name === "document" ? root : root.children.find((c) => c.name === "document");
  const body = doc?.children.find((c) => c.name === "body");
  if (!body) throw new Error("The Word document has no body.");
  const out: Block[] = [];
  const walk = (x: XNode) => {
    for (const c of x.children) {
      if (c.name === "p") {
        const style = c.children.find((k) => k.name === "pPr")?.children.find((k) => k.name === "pStyle")?.attrs.val ?? "";
        out.push({ kind: "p", text: textOf(c), style });
      } else if (c.name === "tbl") out.push({ kind: "table", rows: tableRows(c) });
      else if (c.name === "sdt" || c.name === "sdtContent" || c.name === "customXml") walk(c);
    }
  };
  walk(body);
  return out;
}

const FAMILIES = "AC|AT|AU|CA|CM|CP|IA|IR|MA|MP|PE|PL|PM|PS|PT|RA|SA|SC|SI|SR";
/** A control named at the very start of a text: "AC-2", "AC-02 (01)", "ac-2(1)", "AC-2.1", with what follows. */
const LEAD = new RegExp(`^\\s*(?:control\\s*:?\\s*)?((?:${FAMILIES})\\s*-\\s*\\d{1,2}(?:\\s*\\(\\s*\\d{1,2}\\s*\\)|\\.\\d{1,2})?)(?=$|[\\s:.,–—)-])`, "i");

/** The control a text starts with, as stored for this revision, or null. */
export function leadControl(text: string, rev: Rev): { id: string; rest: string } | null {
  const m = LEAD.exec(text);
  if (!m) return null;
  const raw = (m[1] ?? "").replace(/\s+/g, "").replace(/\.(\d+)$/, "($1)");
  return { id: parseControlId(raw, rev), rest: text.slice(m[0].length).replace(/^[\s:.,–—-]+/, "") };
}

const isHeading = (b: Block) => b.kind === "p" && /^(heading|title)|^\d$/i.test(b.style);
/** Table of contents lines name controls too, with page numbers: never a section. */
const isToc = (b: Block) => b.kind === "p" && /^toc/i.test(b.style);
/**
 * A paragraph that starts a control's section: a heading beginning with the control or, in a document whose control
 * names are not headings, a short line beginning with one. Where headings are used, a line in the text such as
 * "CM-12 (1) Additional FedRAMP Requirements and Guidance:" belongs to the section it is in.
 */
const startsSection = (b: Block, rev: Rev, headingsOnly: boolean) =>
  b.kind === "p" && !isToc(b) && (isHeading(b) || (!headingsOnly && b.text.length <= 160)) && !!leadControl(b.text, rev);

const CONTROL_COL = /^(control|requirement|security control)?\s*(id|identifier|number|no\.?|#)?$|^control$|^control\s*(id|identifier|number)$|^(nist\s*)?(sp\s*)?800-53\s*(control)?/i;
const STATEMENT_COL = /implementation|statement|how\s+(it\s+)?is\s+(the control\s+)?(met|implemented|satisfied)|solution|narrative|description of implementation/i;

/** Statements from a table with a control column and a statement column. */
function fromTable(rows: string[][], rev: Rev): { id: string; text: string }[] {
  for (let h = 0; h < Math.min(rows.length, 3); h++) {
    const head = (rows[h] ?? []).map((c) => c.replace(/\s+/g, " ").trim());
    const ci = head.findIndex((c) => CONTROL_COL.test(c) && c.length > 0 && c.length < 40);
    const si = head.findIndex((c, i) => i !== ci && STATEMENT_COL.test(c));
    if (ci < 0 || si < 0) continue;
    const out: { id: string; text: string }[] = [];
    for (const r of rows.slice(h + 1)) {
      const lc = leadControl(r[ci] ?? "", rev);
      const t = (r[si] ?? "").trim();
      if (lc && t) out.push({ id: lc.id, text: t });
    }
    return out;
  }
  return [];
}

/** A FedRAMP-style statement table: its first row reads "AC-2 What is the solution and how is it implemented?". */
const isSolutionTable = (rows: string[][]) => /what is the solution|how is it implemented/i.test(rows[0]?.join(" ") ?? "");
/** The "Control Summary Information" table, or any table of status check boxes and parameters: not a statement. */
const isSummaryTable = (rows: string[][]) => /control summary|implementation status|control origination|responsible role\s*:/i.test(rows.slice(0, 3).flat().join(" "));

/** "Part a" / "a." / "AC-2(a)" in a statement table's first column, as "a." (empty when there is none). */
function partLabel(cell: string): string {
  const c = cell.trim();
  const m = /^(?:part\s+)?\(?([a-z]|\d{1,2})\)?[.:]?$/i.exec(c) ?? /^req(?:uirement)?\.?\s*(\d{1,2})$/i.exec(c) ?? /\(([a-z])\)$/i.exec(c);
  return m ? `${(m[1] ?? "").toLowerCase()}.` : c ? `${c}:` : "";
}

function solutionText(rows: string[][]): string {
  const lines: string[] = [];
  for (const raw of rows.slice(1)) {
    const r = raw.map((c) => c.trim());
    if (r.length === 1) {
      // One cell: "Part a: what was written" (the FedRAMP template's layout), or just text.
      const m = /^(?:part\s+)?\(?([a-z]|\d{1,2})\)?[.:]\s*([\s\S]*)$/i.exec(r[0] ?? "");
      if (m) { const [, part = "", said = ""] = m; if (said.trim()) lines.push(`${part.toLowerCase()}. ${said.trim()}`); }
      else if (r[0]) lines.push(r[0]);
      continue;
    }
    const body = r.slice(1).filter(Boolean).join("\n");
    // A part label with nothing written beside it (an unfilled template) adds nothing.
    if (!body) { if (r[0] && !partLabel(r[0]).endsWith(".")) lines.push(r[0]); continue; }
    lines.push(`${r[0] ? partLabel(r[0]) : ""} ${body}`.trim());
  }
  return lines.join("\n\n");
}

export type Found = { id: string; label: string; text: string; how: "table" | "section" };
export type DocxRead = { found: Found[]; duplicates: string[] };

/**
 * The statements a Word SSP holds, by control (in the system's revision). A control found twice keeps the longer text,
 * and is listed under `duplicates`. `requirement(id)` gives the control's own text from the catalog, so a paragraph that
 * only repeats the requirement is left out of a narrative section.
 */
export function readSsp(blocks: Block[], rev: Rev, requirement: (id: string) => string = () => ""): DocxRead {
  const got = new Map<string, Found>();
  const dup = new Set<string>();
  const put = (f: Found) => {
    const t = ownLabels(f.text).slice(0, STATEMENT_MAX);
    if (t.length < 3) return;
    const had = got.get(f.id);
    if (had) { dup.add(f.label); if (had.text.length >= t.length) return; }
    got.set(f.id, { ...f, text: t });
  };
  const label = (raw: string) => raw.toUpperCase();
  // 1. Control/statement tables.
  for (const b of blocks) if (b.kind === "table") for (const r of fromTable(b.rows, rev)) put({ id: r.id, label: label(rawLabel(r.id)), text: r.text, how: "table" });
  // 2. Sections that start with a control.
  const headingsOnly = blocks.some((b) => isHeading(b) && !isToc(b) && b.kind === "p" && !!leadControl(b.text, rev));
  const starts = (b: Block) => startsSection(b, rev, headingsOnly);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || !starts(b)) continue;
    const lc = leadControl((b as { text: string }).text, rev)!;
    let j = i + 1;
    for (let x = blocks[j]; x && !starts(x) && !(isHeading(x) && !leadControl((x as { text: string }).text, rev) && /^heading\s*[12]$|^[12]$/i.test((x as { style: string }).style)); x = blocks[++j]);
    const section = blocks.slice(i + 1, j);
    const solution = section.filter((x): x is Extract<Block, { kind: "table" }> => x.kind === "table" && isSolutionTable(x.rows));
    let text: string;
    if (solution.length) text = solution.map((t) => solutionText(t.rows)).filter(Boolean).join("\n\n");
    else {
      const req = norm(requirement(lc.id));
      const parts: string[] = [];
      for (const x of section) {
        if (x.kind === "p") { if (x.text && !isToc(x) && !(req && repeats(x.text, req))) parts.push(x.text); }
        else if (!isSummaryTable(x.rows) && !fromTable(x.rows, rev).length) parts.push(x.rows.map((r) => r.filter(Boolean).join(" | ")).filter(Boolean).join("\n"));
      }
      text = parts.join("\n\n");
    }
    put({ id: lc.id, label: label(rawLabel(lc.id)), text, how: "section" });
    i = j - 1;
  }
  return { found: [...got.values()], duplicates: [...dup] };
}

/**
 * RAMP's own SSP (its printable report and Word export) labels each statement "Implementation:" and writes
 * "Not documented." where there is none, so reading one back takes the label off and brings nothing in for a blank.
 */
function ownLabels(text: string): string {
  const t = text.trim();
  if (/^implementation:\s*not documented\.?(\s|$)/i.test(t)) return ""; // what follows (responsible role, provider's text) isn't a statement
  return t.replace(/^implementation:[ \t]*/i, "");
}

/** "ac-2.1" or "r4_ac-2.1" as "AC-2(1)". */
export const rawLabel = (id: string) => id.replace(/^r4_/, "").replace(/\.(\d+)$/, "($1)").toUpperCase();

const norm = (s: string) => s.toLowerCase().replace(/\[[^\]]*\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
/** Whether a paragraph only repeats the control's requirement: most of its words appear in it, in a long enough run. */
function repeats(par: string, req: string): boolean {
  const p = norm(par);
  if (p.length < 20) return req.includes(p) && p.length > 0;
  const words = p.split(" ");
  const reqWords = new Set(req.split(" "));
  const inReq = words.filter((w) => reqWords.has(w)).length / words.length;
  return inReq >= 0.9 || req.includes(p.slice(0, 80));
}
