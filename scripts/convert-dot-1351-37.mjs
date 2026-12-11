// Rebuilds the bundled DOT Order 1351.37 profile in data/profiles from the Department of Transportation's PDF:
//   node scripts/convert-dot-1351-37.mjs <DOT-1351.37.pdf> data/profiles
// The PDF is "DOT Order 1351.37, Departmental Cybersecurity Policy" (CIOP Chapter 37), dated 21 Jun 2011. Reads its
// words with scripts/pdf-words.mjs (poppler's pdftotext -bbox), leaving out the running header ("DOT Order 1351.37
// Departmental Cybersecurity Policy"), the footer ("DOT Order 1351.37, 21 Jun 2011  Page N of 58"), the "(Table of
// Contents)" links, and the footnotes and their marks (set in smaller type than the text: footnote numbers at the
// margin, marks raised beside a word; both are checked to run 1 to 7).
//
// The copy this is built from skips the document's page 42: its pages run 1 to 41 of 58 and then Appendix A. So
// 37.10.2.4 stops mid-sentence ("… the DOT CISO deems more") and Section 37.11 (Approval), which the table of contents
// lists on page 42, is missing. Both are kept as they are and the converter checks for exactly that gap.
//
// The profile is Sections 37.1 to 37.10 as numbered in the Order. A section, or a numbered paragraph (37.4.6), with
// numbered paragraphs under it is a heading holding its own text; any other is a requirement (37.4.1, 37.4.6.1). A
// section's text is its paragraphs before its first numbered one; a paragraph's text runs to the next numbered one.
// The labels that group 37.5's roles ("Component Level: …", "Program Level - …", "DOT-wide Level – …", "Information
// System Level - …", "Special Cybersecurity Teams, Groups, and Councils") sit between numbered paragraphs; they stay in
// 37.5's own text, in order, rather than in the paragraph before them. Bulleted lists (the bullets are images, with no
// text) are kept as "•" lines: a bullet starts at an indented line after a line at the margin or with the wider spacing
// between bullets (16.7 points or more, against 15.9 within one). Lettered and roman lists ("a)", "i)") are kept on lines of their own.
// The PDF's font maps the curly quotes to "―" and "‖" (the rendered page shows “Privacy Act”); they are decoded back.
// Appendixes A (authorities), B (glossary) and C (acronyms) are left out.
// Checks: the sections are the table of contents' 37.1 to 37.11 less 37.11; numbered paragraphs run in order under
// their parents; footnote numbers and marks both run 1 to 7; no header or footer text is left in.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-dot-1351-37.mjs <DOT-1351.37.pdf> <output folder>"); process.exit(1); }
const pages = pdfWords(pdf);
const text = (ws) => ws.map((w) => w.t).join(" ");
const all = pages.flatMap((p) => p.lines.map((l) => text(l.words))).join("\n");
if (!/DOT Order 1351\.37 Departmental Cybersecurity Policy/.test(all) || !/DOT Order 1351\.37, 21 Jun 2011/.test(all)) { console.error("This doesn't look like DOT Order 1351.37 (21 Jun 2011)."); process.exit(1); }
const problems = [];
const GROUPS = [/^Department Level: All Department level roles/, /^Component Level: All Component roles/, /^Program Level - Program level roles/, /^DOT-wide Level – These roles/, /^Information System Level - System level roles/, /^Special Cybersecurity Teams, Groups, and Councils$/];
const QUOTES = (s) => s.replace(/―/g, "“").replace(/‖/g, "”");

// ---- Table of contents (page 1) ----
const toc = [];
for (const l of pages[0].lines) { const m = /^Section (37\.\d+) (.+?) ?\.{4,}/.exec(text(l.words)); if (m) toc.push({ id: m[1], title: m[2] }); }

// ---- Body lines ----
const body = [], notes = [], marks = [];
const pageNums = [];
let started = false, done = false;
for (const p of pages) {
  if (done) break;
  for (const l of p.lines) {
    const t = text(l.words);
    const pm = /^DOT Order 1351\.37, 21 Jun 2011 Page (\d+) of 58$/.exec(t);
    if (pm) { pageNums.push(Number(pm[1])); continue; }
    if (t === "DOT Order 1351.37 Departmental Cybersecurity Policy" || t === "(Table of Contents)") continue;
    if (/^Appendix A Authorities and Guidance$/.test(t)) { done = true; break; }
    if (!started) { if (t === "Section 37.1 Purpose") started = true; else continue; }
    // Small type: footnote numbers (at the margin) and marks (beside a word) and the footnotes' text.
    const small = (w) => w.y2 - w.y < 9.5;
    for (const w of l.words.filter(small)) if (/^\d{1,2}$/.test(w.t)) (w.x < 80 ? notes : marks).push(Number(w.t));
    const ws = l.words.filter((w) => !small(w));
    if (!ws.length) continue;
    body.push({ page: p.page, y: l.y2, x: ws[0].x, x2: ws.at(-1).x2, t: QUOTES(text(ws)) });
  }
}
const seq = (a) => a.length === 7 && a.every((n, i) => n === i + 1);
if (!seq(notes) || !seq(marks.sort((a, b) => a - b))) problems.push(`Footnote numbers ${notes.join(",")}, marks ${marks.join(",")}`);
if (pageNums.join() !== Array.from({ length: 41 }, (_, i) => i + 1).join()) problems.push(`Pages ${pageNums.join(",")}: expected 1 to 41 (page 42 missing from this copy)`);

// ---- Structure ----
const rows = [], byId = new Map();
let cur = null, para = null, prev = null, sec = null;
const add = (r) => { r.text = []; r.kids = 0; rows.push(r); byId.set(r.id, r); return r; };
const newPara = (r, s) => { para = [s]; r.text.push(para); };
for (const b of body) {
  const s = b.x < 80 && /^Section (37\.\d+) (.+)$/.exec(b.t);
  if (s) {
    const want = toc[rows.filter((r) => !r.parent).length];
    if (!want || s[1] !== want.id || s[2] !== want.title) problems.push(`"${b.t}" isn't the contents' next section (${want?.id} ${want?.title})`);
    cur = sec = add({ id: s[1], parent: "", title: s[2] }); para = null; prev = b; continue;
  }
  const n = /^(37(?:\.\d+){2,})\s+(.*)$/.exec(b.t);
  if (n) {
    const parent = n[1].replace(/\.\d+$/, "");
    const pr = byId.get(parent);
    if (!pr) { problems.push(`${n[1]}: no parent ${parent}`); continue; }
    if (Number(n[1].split(".").at(-1)) !== pr.kids + 1) problems.push(`${n[1]} after ${pr.kids} under ${parent}`);
    pr.kids++;
    cur = add({ id: n[1], parent, title: "" }); newPara(cur, n[2]); prev = b; continue;
  }
  if (GROUPS.some((g) => g.test(b.t))) { newPara(sec, b.t); prev = { ...b, group: true }; continue; }
  if (prev?.group && b.x < 80 && para && sec.text.includes(para) && !/[.:]$/.test(prev.t)) { para.push(b.t); prev = { ...b, group: true }; continue; }
  const samePage = prev && prev.page === b.page;
  const dy = samePage ? b.y - prev.y : 0;
  const listItem = /^([a-z]|[ivx]+)\)\s/.test(b.t);
  // Lines are 15.9 points apart within a paragraph or a bullet, 16.7 or more between bullets, and 20 or more between
  // paragraphs. Over a page break, a line ending in a full stop, colon or semicolon ends its
  // paragraph or bullet.
  const ended = prev && /[.:;]$/.test(prev.t);
  // A bullet: an indented line, starting with a capital, after a line at the margin or a bullet's end.
  const bullet = b.x > 100 && !listItem && /^[A-Z“]/.test(b.t) && (!prev || prev.x < 80 || (samePage ? dy > 16.3 : ended));
  if (bullet) { newPara(cur, "• " + b.t); prev = b; continue; }
  // A line at the margin never carries on an indented one.
  if (listItem || !para || dy > 20 || (b.x < 80 && prev && prev.x > 100) || (!samePage && ended)) { newPara(cur, b.t); prev = b; continue; }
  para.push(b.t); prev = b;
}
// The sections are the contents' less 37.11 (on the missing page 42).
const secs = rows.filter((r) => !r.parent).map((r) => r.id).join();
if (secs !== toc.filter((t) => t.id !== "37.11").map((t) => t.id).join() || !toc.some((t) => t.id === "37.11")) problems.push(`Sections ${secs}`);

const join = (p) => p.reduce((s, l) => (/\S-$/.test(s) && !/^(and|or)\s/.test(l) ? s + l : s + " " + l));
const outRows = rows.map((r) => ({ id: r.id, parent: r.parent, title: r.title, text: r.text.map(join).join("\n"), type: r.kids ? "Domain" : "Requirement" }));
for (const r of outRows) {
  if (/DOT Order 1351\.37|Table of Contents/.test(r.text)) problems.push(`${r.id}: header or footer text left in`);
  if (r.type === "Requirement" && !r.text) problems.push(`${r.id}: empty requirement`);
}
const last = outRows.find((r) => r.id === "37.10.2.4");
if (!last || !last.text.endsWith("the DOT CISO deems more")) problems.push("37.10.2.4 doesn't stop where page 41 does");
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "dot-order-1351-37.csv");
fs.writeFileSync(file, csv(outRows));
console.log(`Wrote ${file}: ${outRows.length} rows, ${outRows.filter((r) => r.type === "Requirement").length} requirements.`);
