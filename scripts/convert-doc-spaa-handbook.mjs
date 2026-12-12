// Rebuilds the bundled DOC Security and Privacy Assessment & Authorization (SPA&A) Handbook profile in data/profiles
// from the Department of Commerce's PDF:
//   node scripts/convert-doc-spaa-handbook.mjs <handbook.pdf> data/profiles
// The PDF is the "Security and Privacy Assessment & Authorization (SPA&A) Handbook", Version 1.1 (January 2025), from
// the Office of Cybersecurity and IT Risk Management (OCRM), Office of the Chief Information Officer, approved by the
// DOC CISO/DCIO on 2025-01-22. Reads its words with scripts/pdf-words.mjs (poppler's pdftotext -bbox), leaving out the
// running footer ("Security and Privacy Assessment & Authorization Handbook | N"), the footnotes at the foot of a page
// and their marks (numbers set small on a line of their own).
//
// The profile is sections 1 to 5 as numbered (1, 1.1 … 1.4.4, 2, 3, 4, 4.1 … 4.8.7, 5), titled as printed (each
// heading is checked against the table of contents). A section with numbered subsections is a heading, holding the
// paragraphs before its first subsection; the others are requirements. Paragraphs are lines of their own; bullets are
// "• " lines and second-level "o" bullets "◦ " lines. Tables 4-1 to 4-8 (each RMF step's tasks, with their activity and
// outcome) are kept in the text of the section they sit in, after their caption, one row per line as
// "Task: …; Activity: …; Outcome: …". Figure 3.1 is an image: only its caption is kept.
// Left out: the cover, the table of contents, the revision history and approval page, the footnotes, and Appendixes A
// (acronyms), B (glossary), C (roles and responsibilities), D (information system registration process), E (control
// tailoring guide), F (control assessment process) and G (cloud service provider assessment guide).
// Checks: the sections are the table of contents' sections 1 to 5, in order, with the same titles; the footnote marks
// left out run 1 to 13 and match the footnotes left out; every table row has its three cells; no footer text, table
// text or small type is left over.
// Spacing fix: where a left-out footnote mark stood between a word and the punctuation after it ("units 1)", "system 7.")
// the punctuation is joined back to its word; each one is counted (JOINS).
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-doc-spaa-handbook.mjs <handbook.pdf> <output folder>"); process.exit(1); }
const pages = pdfWords(pdf);
const lineText = (l) => l.words.map((w) => w.t).join(" ").replace(/\s+/g, " ").trim();
const all = pages.flatMap((p) => p.lines.map(lineText)).join("\n");
if (!/Security and Privacy Assessment & Authorization \(SPA&A\)/.test(all) || !/Version 1\.1/.test(all) || !/Ryan A Higgins/.test(all)) { console.error("This doesn't look like the DOC SPA&A Handbook, Version 1.1."); process.exit(1); }
const problems = [];
const JOINS = 8; // "units )", "system .", "scope .", "Standard ;" and the like
const FOOTNOTES = 13;

// ---- Table of contents (pages 2 to 4) ----
const toc = [];
for (const p of pages.slice(1, 4)) for (const l of p.lines) {
  const m = /^(\d+(?:\.\d+)*)\s+(.+?)\s*(?:\.\s*)+\d+$/.exec(lineText(l));
  if (m) toc.push({ id: m[1], title: m[2].replace(/\s+/g, " ") });
}

// ---- Body lines: page 6 ("1 Introduction") up to "Appendix A: Acronyms" ----
const H = (l) => Math.max(...l.words.map((w) => w.y2 - w.y));
const body = [];
const marks = [], notes = [];
let joins = 0, done = false;
for (const p of pages.slice(5)) {
  if (done) break;
  let L = p.lines.map((l) => ({ page: p.page, x: l.words[0].x, x2: Math.max(...l.words.map((w) => w.x2)), y: l.y2, h: H(l), t: lineText(l), words: l.words }));
  L = L.filter((l) => !/^Security and Privacy Assessment & Authorization Handbook \| \d+$/.test(l.t));
  const end = L.findIndex((l) => l.t === "Appendix A: Acronyms");
  if (end >= 0) { L = L.slice(0, end); done = true; }
  // Footnotes: from the first line that starts with a raised number, at the margin, in the lower part of the page.
  const fn = L.findIndex((l) => l.y > 400 && l.words[0].sup && l.x < 80);
  if (fn >= 0) {
    for (const l of L.slice(fn)) { if (l.words[0].sup) notes.push(Number(l.words[0].t)); }
    L = L.slice(0, fn);
  }
  // Footnote marks: a number set small (under 11 points) on a line of its own.
  const kept = [];
  for (const l of L) {
    // A mark set as a raised number in a line (Table 4-5's "Standard 8 ;").
    for (let k = l.words.length - 1; k > 0; k--) {
      if (!l.words[k].sup) continue;
      marks.push(Number(l.words[k].t));
      l.words.splice(k, 1);
      if (/^[.,;:)]/.test(l.words[k]?.t ?? "")) { l.words[k - 1].t += l.words[k].t; l.words.splice(k, 1); joins++; }
      l.t = lineText(l);
    }
    if (/^\d{1,2}$/.test(l.t) && l.h < 11) {
      marks.push(Number(l.t));
      // The line beside it: punctuation the mark kept apart from its word is joined back.
      const by = L.find((o) => o !== l && Math.abs(o.y - l.y - 5.7) < 3);
      const w = by?.words.find((w) => Math.abs(w.x - l.x2) < 4 && /^[.,;:)]/.test(w.t));
      if (w) { const i = by.words.indexOf(w); by.words[i - 1].t += w.t; by.words.splice(i, 1); by.t = lineText(by); joins++; }
      continue;
    }
    kept.push(l);
  }
  body.push(...kept);
}
if (marks.join() !== Array.from({ length: FOOTNOTES }, (_, i) => i + 1).join()) problems.push(`footnote marks ${marks.join()} aren't 1 to ${FOOTNOTES}`);
if (notes.join() !== marks.join()) problems.push(`footnotes ${notes.join()} don't match the marks ${marks.join()}`);
if (joins !== JOINS) problems.push(`${joins} punctuation joins, expected ${JOINS}`);

// ---- Tables: caption, then "Task Activity Outcome" header(s), then rows in small type ----
const tables = [];
function readTable(lines, i) {
  const cap = lines[i];
  const rows = [];
  let cols = null, j = i + 1, row = null;
  for (; j < lines.length; j++) {
    const l = lines[j];
    if (l.t === "Task Activity Outcome") { cols = l.words.slice(1).map((w) => w.x - 4); continue; }
    if (l.h > 14.5 || !cols) break;
    const cells = [[], [], []];
    for (const w of l.words) cells[w.x < cols[0] ? 0 : w.x < cols[1] ? 1 : 2].push(w.t);
    if (/^Task\b/.test(cells[0].join(" "))) { row = [[], [], []]; rows.push(row); }
    if (!row) { problems.push(`table ${cap.t}: text before its first row`); break; }
    cells.forEach((c, k) => { if (c.length) row[k].push(c.join(" ")); });
  }
  const text = [cap.t, ...rows.map((r) => {
    if (r.some((c) => !c.length)) problems.push(`table ${cap.t}: a row with an empty cell (${r[0].join(" ")})`);
    return ["Task", "Activity", "Outcome"].map((h, k) => `${h}: ${join(r[k])}`).join("; ");
  })].join("\n");
  tables.push({ caption: cap.t, rows: rows.length });
  return { text, next: j };
}

// Joins a paragraph's lines; a line that ends in a hyphen joins the next with no space ("non-" / "financial").
function join(ls) {
  let s = ls[0] ?? "";
  for (const l of ls.slice(1)) s += /\S-$/.test(s) && !/\s-$/.test(s) ? l : ` ${l}`;
  return s.replace(/[ \t]+/g, " ").trim();
}

// A second-level bullet's "o" sits on a line of its own, a little lower than its text: it goes in front of that text.
for (let i = body.length - 1; i >= 0; i--) {
  const o = body[i];
  if (o.t !== "o") continue;
  const by = body.find((l) => l !== o && l.page === o.page && Math.abs(l.y - o.y) < 6 && l.x > o.x);
  if (!by) { problems.push(`page ${o.page}: an "o" bullet with no text beside it`); continue; }
  by.t = `◦ ${by.t}`; by.bullet = true;
  body.splice(i, 1);
}

// ---- Sections ----
const HEAD = /^(\d+(?:\.\d+){0,2})\s+(\S.*)$/;
const secs = [];
let cur = null, para = null, prev = null;
const RIGHT = 500; // a line that ends a sentence short of this is a paragraph's last
for (let i = 0; i < body.length; i++) {
  const l = body[i];
  let m = HEAD.exec(l.t);
  if (m && l.x < 75 && l.h > 16.4) {
    const want = toc.find((t) => t.id === m[1]);
    let title = m[2];
    while (want && title !== want.title && want.title.startsWith(title) && HEAD.exec(body[i + 1]?.t ?? "") === null) { i++; title += ` ${body[i].t}`; }
    cur = { id: m[1], title, paras: [] }; secs.push(cur); para = null; prev = null;
    continue;
  }
  if (!cur) { problems.push(`text before the first section: ${l.t}`); continue; }
  if (/^Table \d-\d: /.test(l.t)) { const t = readTable(body, i); cur.paras.push([t.text]); i = t.next - 1; para = null; prev = null; continue; }
  if (/^Figure \d\.\d: /.test(l.t)) { cur.paras.push([l.t]); para = null; prev = null; continue; }
  if (l.h < 14.5) { problems.push(`small type outside a table on page ${l.page}: ${l.t}`); continue; }
  let t = l.t;
  let brk = false;
  if (/^[\uF0A7\uF0B7]/.test(t)) { t = `• ${t.replace(/^[\uF0A7\uF0B7]\s*/, "")}`; brk = true; }
  if (l.bullet) brk = true;
  if (!para || !prev) brk = true;
  else if (prev.page === l.page && l.y - prev.y > 24) brk = true;
  else if (/[.:”;]$/.test(prev.t) && prev.x2 < RIGHT) brk = true;
  else if (l.x < prev.x - 10) brk = true; // back to the margin after a bullet
  if (brk) { para = [t]; cur.paras.push(para); } else para.push(t);
  prev = l;
}

// ---- Checks against the table of contents ----
const want = toc.filter((t) => /^[1-5](\.|$)/.test(t.id));
if (want.map((t) => `${t.id} ${t.title}`).join("\n") !== secs.map((s) => `${s.id} ${s.title}`).join("\n")) {
  for (let k = 0; k < Math.max(want.length, secs.length); k++) if (`${want[k]?.id} ${want[k]?.title}` !== `${secs[k]?.id} ${secs[k]?.title}`) { problems.push(`section ${k}: contents "${want[k]?.id} ${want[k]?.title}", body "${secs[k]?.id} ${secs[k]?.title}"`); break; }
}
if (tables.map((t) => t.caption.slice(0, 9)).join() !== Array.from({ length: 8 }, (_, i) => `Table 4-${i + 1}`).join()) problems.push(`tables ${tables.map((t) => t.caption).join(", ")}`);

const rows = secs.map((s) => {
  const parent = s.id.includes(".") ? s.id.replace(/\.\d+$/, "") : "";
  const type = secs.some((c) => c.id.replace(/\.\d+$/, "") === s.id && c.id !== s.id) ? "Domain" : "Requirement";
  return { id: s.id, parent, title: s.title, text: s.paras.map(join).join("\n"), type };
});
for (const r of rows) if (/Handbook \| \d|^\d{1,2}$/m.test(r.text)) problems.push(`${r.id}: footer or mark left in`);
const n = rows.filter((r) => r.type === "Requirement").length;
if (n !== 60) problems.push(`${n} requirements, expected 60`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "doc-spaa-handbook-v1.1.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.length} rows, ${n} requirements, ${tables.length} tables (${tables.reduce((a, t) => a + t.rows, 0)} rows).`);
