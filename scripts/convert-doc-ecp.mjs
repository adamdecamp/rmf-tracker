// Rebuilds the bundled DOC Enterprise Cybersecurity Policy (ECP) profile in data/profiles from the Department of
// Commerce's PDF:
//   node scripts/convert-doc-ecp.mjs <ecp.pdf> data/profiles
// The PDF is the "Department of Commerce Enterprise Cybersecurity Policy (ECP)", Version 1.1, September 2022, from the
// Office of Cybersecurity and IT Risk Management (OCRM), Office of the Chief Information Officer. Reads its words with
// scripts/pdf-words.mjs (poppler's pdftotext -bbox), leaving out the running footer ("Department of Commerce /
// Enterprise Cybersecurity Policy (ECP)" and the page number), the footnotes at the foot of a page and their marks
// (raised numbers) in the text.
//
// The profile is sections 1 to 4 as numbered in the document (1, 1.1 … 4.1.20, 4.2), titled from the table of
// contents (each title is checked against the heading in the body). A section with numbered subsections, or with a
// lettered list of its own ("Bureaus must:" followed by i., ii., …), is a heading; the list's items are its
// requirements, with IDs from the section's number and the item's numeral as printed (4.1.1.i, 4.1.1.ii). Any other
// section is a requirement. A heading's text is the paragraphs it holds (before its list, and any after it, as in 3.1);
// an item's text is its sentence, with the lettered sub-items (a., b.) it holds on lines of their own. Bullets (U+F0A7, a Wingdings square)
// are kept as "•" lines in the text they belong to. Appendixes A (authorities), B (acronyms) and C (glossary) and the
// table of contents are left out.
// Checks: the sections are the table of contents' sections, in order; each list is numbered i., ii., … in order; the
// footnote marks left out are numbered 1 to N in order and match the footnotes left out; no footer text is left in.
// Spacing fix: a comma or full stop that a left-out footnote mark kept apart from its word is joined back to it
// ("possible ," in section 4); each one is listed in JOINS.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-doc-ecp.mjs <ecp.pdf> <output folder>"); process.exit(1); }
const pages = pdfWords(pdf);
const lineText = (l) => l.words.map((w) => w.t).join(" ");
const all = pages.flatMap((p) => p.lines.map(lineText)).join("\n");
if (!/Enterprise Cybersecurity Policy \(ECP\)/.test(all) || !/September 2022/.test(all) || !/Version 1\.1/.test(all)) { console.error("This doesn't look like the DOC ECP, Version 1.1 (September 2022)."); process.exit(1); }
const problems = [];
const JOINS = ["possible ,"];

// ---- Table of contents (pages 2 and 3) ----
const toc = [];
for (const p of pages.slice(1, 3)) for (const l of p.lines) {
  const m = /^(\d+(?:\.\d+)*)\s+(.+?)\s*\.{4,}/.exec(lineText(l));
  if (m) toc.push({ id: m[1], title: m[2] });
}

// ---- Body lines: pages from "1 Introduction" up to "Appendix A" ----
const body = [];
const marks = [], notes = [];
let started = false, done = false;
for (const p of pages.slice(3)) {
  if (done) break;
  let inNotes = false;
  for (let k = 0; k < p.lines.length; k++) {
    const l = p.lines[k];
    if (l.y2 >= 725) continue; // page number and running footer
    const t = lineText(l);
    if (/^Appendix A:/.test(t)) { done = true; break; }
    if (!started) { if (t === "1 Introduction") started = true; else continue; }
    if (l.words[0].sup && l.words[0].x < 80) inNotes = true;
    if (inNotes) { if (l.words[0].sup) notes.push(Number(l.words[0].t)); continue; }
    // A footnote mark set on a line of its own, a little above the line it belongs to.
    const next = p.lines[k + 1];
    if (l.words.every((w) => /^\d{1,2}$/.test(w.t)) && next && next.y2 - l.y2 > 3 && next.y2 - l.y2 < 8) { marks.push(...l.words.map((w) => Number(w.t))); continue; }
    const words = l.words.filter((w) => { if (w.sup) marks.push(Number(w.t)); return !w.sup; });
    if (words.length) body.push({ page: p.page, y: l.y2, x: words[0].x, t: words.map((w) => w.t).join(" ") });
  }
}
const seq = (a) => a.every((n, i) => n === i + 1);
if (!seq(marks) || !seq(notes) || marks.length !== notes.length) problems.push(`Footnote marks ${marks.join(",")} vs footnotes ${notes.join(",")}`);

// ---- Structure ----
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"];
const rows = [], byId = new Map();
let sec = null, item = null, para = null, prev = null, ti = 0;
const newPara = (target, s) => { para = [s]; target.text.push(para); };
for (const b of body) {
  const h = b.x < 75 && /^(\d+(?:\.\d+)*)\s+(\S.*)$/.exec(b.t);
  if (h && toc[ti] && h[1] === toc[ti].id) {
    if (h[2] !== toc[ti].title) problems.push(`${h[1]}: body heading "${h[2]}" isn't the contents' "${toc[ti].title}"`);
    const parent = h[1].includes(".") ? h[1].replace(/\.\d+$/, "") : "";
    sec = { id: h[1], parent, title: toc[ti].title, text: [], items: [], type: "Requirement" };
    rows.push(sec); byId.set(sec.id, sec); if (parent) byId.get(parent).type = "Domain";
    ti++; item = null; para = null; prev = b; continue;
  }
  const r = b.x < 90 && /^([ivx]+)\.\s+(.*)$/.exec(b.t);
  if (r && ROMAN.includes(r[1])) {
    if (r[1] !== ROMAN[sec.items.length]) problems.push(`${sec.id}: item ${r[1]} after ${sec.items.length} items`);
    item = { id: `${sec.id}.${r[1]}`, parent: sec.id, title: "", text: [], type: "Requirement" };
    sec.items.push(item); sec.type = "Domain"; newPara(item, r[2]); prev = b; continue;
  }
  const lettered = b.x >= 120 && /^[a-z]\.\s/.test(b.t);
  if (lettered && item) { newPara(item, b.t); prev = b; continue; }
  if (/^\uF0A7\s/.test(b.t)) { newPara(item ?? sec, "• " + b.t.slice(2)); prev = b; continue; }
  if (b.x < 75) {
    // A margin line: a new paragraph after a gap or a list, else the paragraph goes on (also over a page break).
    const gap = prev && prev.page === b.page ? b.y - prev.y > 16 : false;
    const afterList = prev && prev.x > 75;
    if (!para || gap || (afterList && prev.page === b.page)) { item = null; newPara(sec, b.t); }
    else if (afterList) problems.push(`${sec.id}: page ${b.page} opens at the margin after a list: "${b.t}"`);
    else para.push(b.t);
    prev = b; continue;
  }
  if (!para) problems.push(`${sec?.id}: stray line "${b.t}"`); else para.push(b.t);
  prev = b;
}
if (rows.map((r) => r.id).join() !== toc.map((t) => t.id).join()) problems.push(`Sections ${rows.map((r) => r.id).join()} vs contents ${toc.map((t) => t.id).join()}`);

// ---- Text ----
const join = (p) => p.reduce((s, l) => (/\S-$/.test(s) && !/^(and|or)\s/.test(l) ? s + l : s + " " + l));
const joined = new Map(JOINS.map((j) => [j, 0]));
const fix = (s) => { for (const j of JOINS) { const n = s.split(j).length - 1; if (n) { joined.set(j, joined.get(j) + n); s = s.replaceAll(j, j.replace(" ", "")); } } return s; };
const outRows = [];
for (const s of rows) {
  outRows.push({ id: s.id, parent: s.parent, title: s.title, text: fix(s.text.map(join).join("\n")), type: s.type });
  for (const it of s.items) outRows.push({ id: it.id, parent: it.parent, title: "", text: fix(it.text.map(join).join("\n")), type: it.type });
}
for (const [j, n] of joined) if (n !== 1) problems.push(`Join "${j}" applied ${n} times`);
for (const r of outRows) {
  if (/Department of Commerce\s*Enterprise Cybersecurity Policy/.test(r.text)) problems.push(`${r.id}: footer text left in`);
  if (/\s[,.;:](\s|$)/.test(r.text)) problems.push(`${r.id}: spaced punctuation in "${r.text.match(/.{0,30}\s[,.;:](\s|$)/)[0]}"`);
  if (r.type === "Requirement" && !r.text) problems.push(`${r.id}: requirement without text`);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "doc-ecp-v1.1.csv");
fs.writeFileSync(file, csv(outRows));
console.log(`Wrote ${file}: ${outRows.length} rows, ${outRows.filter((r) => r.type === "Requirement").length} requirements.`);
