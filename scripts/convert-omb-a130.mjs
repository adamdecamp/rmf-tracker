// Rebuilds the bundled OMB Circular A-130 profile in data/profiles from OMB's PDF of the circular:
//   node scripts/convert-omb-a130.mjs a130revised.pdf data/profiles
// The PDF is https://obamawhitehouse.archives.gov/sites/default/files/omb/assets/OMB/circulars/a130/a130revised.pdf,
// the July 28, 2016 revision. It is tagged, so it is read with scripts/pdf-tagged.mjs: footnotes and footnote marks
// (set smaller than the body) are left out, and the pieces a tag splits a paragraph into, or a page break, are
// rejoined.
// The circular numbers its text 1. → a. → 1) → a) → i.; the profile keeps that numbering, dotted: 5.a.1.a.i, and
// Appendix I 4.e.1 / Appendix II 5.a for the appendixes. A numbered item with items under it is a heading over them;
// one with none is a requirement. An item that opens with a short title ("1) Strategic Planning") takes it as its
// title. Text without a number continues the item before it, one paragraph per line.
// Section 10 (Definitions) and Appendix I's References are left out.
// Checks: each level's numbers run in order, every letter and digit of the body lands in the profile, and the counts
// below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfBlocks, joinLines } from "./pdf-tagged.mjs";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 436, requirements: 372 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-omb-a130.mjs <a130revised.pdf> <output folder>"); process.exit(1); }
const problems = [];
const all = pdfBlocks(pdf);
const t = (b) => joinLines(b.lines).replace(/\s+/g, " ").trim();
const at = (re, from = 0) => all.findIndex((b, i) => i >= from && re.test(t(b)));
const start = at(/^1\. Introduction$/, at(/^Appendix II: Responsibilities for Managing Personally Identifiable Information$/) + 1);
const app1 = at(/^Appendix I to OMB Circular A-130$/), app2 = at(/^Appendix II to OMB Circular A-130$/);
if (start < 0 || app1 < start || app2 < app1) { console.error("This isn't the 2016 revision of OMB Circular A-130."); process.exit(1); }
const PARTS = [{ prefix: "", from: start, to: app1 }, { prefix: "Appendix I ", from: app1 + 1, to: app2 }, { prefix: "Appendix II ", from: app2 + 1, to: all.length }];

// Number styles, outermost first. "i." is both a letter and a numeral; the one that continues the numbering wins.
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
const LOWER = [..."abcdefghijklmnopqrstuvwxyz"];
const DIGITS = Array.from({ length: 40 }, (_, i) => String(i + 1));
const STYLES = [
  { seq: DIGITS, re: /^(\d+)\.(?:\s+|$)/ },
  { seq: LOWER, re: /^([a-z])\.(?:\s+|$)/ },
  { seq: DIGITS, re: /^(\d+)\)(?:\s+|$)/ },
  { seq: LOWER, re: /^([a-z])\)(?:\s+|$)/ },
  { seq: ROMAN, re: /^([ivx]+)\.(?:\s+|$)/ },
];
const marker = (s) => STYLES.map((st, k) => ({ k, m: st.re.exec(s) })).filter((x) => x.m && STYLES[x.k].seq.includes(x.m[1]));

// Paragraphs: body-size blocks, a block that doesn't open with a number continuing the paragraph before it when it
// starts in lower case, follows a split ("i." alone, a footnote mark) or follows a page break mid-sentence.
function paragraphs(blocks) {
  const out = [];
  for (const b of blocks) {
    if (b.size < 11 || b.tag === "Footnote") continue;
    const s = t(b);
    if (!s) continue;
    const prev = out.at(-1);
    const opens = marker(s).length > 0;
    const cont = prev && !opens && (/^[a-z,;:.)]/.test(s) || b.tag === "Span" || prev.split || (b.page > prev.page && !/[.:;?!”")]$/.test(prev.text)) || /^[a-z]\)$|^\d+\)$|^[ivx]+\.$|^[a-z]\.$|^\d+\.$/.test(prev.text));
    if (cont) { prev.text = /\S-$/.test(prev.text) ? prev.text + s : /^[,;:.)]/.test(s) ? prev.text + s : `${prev.text} ${s}`; prev.page = b.page; prev.split = false; continue; }
    out.push({ text: s, page: b.page, x: b.x, split: false });
  }
  return out;
}

const rows = [];
let got = "", want = "";
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
for (const part of PARTS) {
  const blocks = all.slice(part.from, part.to);
  want += blocks.filter((b) => b.size >= 11 && b.tag !== "Footnote").map(t).join("");
  const paras = paragraphs(blocks);
  const stack = []; // open items: { k (style), v, row }
  let skipping = false;
  for (const p of paras) {
    const cands = marker(p.text).filter(({ k, m }) => {
      const depth = stack.findIndex((s) => s.k === k);
      if (depth >= 0) return STYLES[k].seq.indexOf(m[1]) === STYLES[k].seq.indexOf(stack[depth].v) + 1;
      return m[1] === STYLES[k].seq[0] && k > (stack.at(-1)?.k ?? -1);
    });
    if (!cands.length) {
      if (!stack.length) { if (part.prefix) got += p.text; else problems.push(`${part.prefix}text before 1.: ${p.text.slice(0, 60)}`); continue; }
      const row = stack.at(-1).row;
      if (row) row.lines.push(p.text);
      got += p.text;
      continue;
    }
    // "i." after "h." is the next letter or a first numeral: the one set at the indent of the items it would follow
    // wins, else the deepest reading.
    const depthOf = (x) => stack.findIndex((s) => s.k === x.k);
    const c = cands.find((x) => depthOf(x) >= 0 && Math.abs(stack[depthOf(x)].x - p.x) <= 4) ?? cands.sort((a, b) => (depthOf(b) < 0 ? 99 : depthOf(b)) - (depthOf(a) < 0 ? 99 : depthOf(a)))[0];
    const depth = stack.findIndex((s) => s.k === c.k);
    stack.length = depth >= 0 ? depth : stack.length;
    const parent = stack.at(-1);
    const id = part.prefix + [...stack.map((s) => s.v), c.m[1]].join(".");
    const body = p.text.slice(c.m[0].length);
    got += c.m[1] + body;
    // Section 10 (Definitions) and Appendix I's References stay out.
    const skip = stack.length === 0 && ((!part.prefix && c.m[1] === "10") || (part.prefix === "Appendix I " && /^References$/.test(body)));
    if (stack.length === 0) skipping = skip;
    if (skipping) { stack.push({ k: c.k, v: c.m[1], x: p.x, row: null }); continue; }
    const row = { id, parent: parent?.row?.id ?? "", title: "", lines: [body], type: "Requirement" };
    if (parent?.row) parent.row.type = "Domain";
    rows.push(row);
    stack.push({ k: c.k, v: c.m[1], x: p.x, row });
  }
}
for (const r of rows) {
  // A short first line with more after it is the item's title: "1) Strategic Planning", "a. Planning and Budgeting".
  if (r.lines.length > 1 && r.lines[0].length <= 90 && !/[.:;,]$/.test(r.lines[0]) || (r.type === "Domain" && r.lines.length === 1 && r.lines[0].length <= 90 && !/[.:;,]$/.test(r.lines[0]))) r.title = r.lines.shift();
  r.text = r.lines.join("\n");
  delete r.lines;
}
const ids = new Set();
for (const r of rows) { if (ids.has(r.id)) problems.push(`Duplicate ID ${r.id}.`); ids.add(r.id); }
if (an(got) !== an(want)) {
  const a = an(got), b = an(want);
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${a.slice(i, i + 60)}" vs PDF "${b.slice(i, i + 60)}".`);
}
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.slice(0, 30).join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "omb-a-130.csv"), csv(rows));
console.log(`omb-a-130.csv: ${rows.length} rows, ${reqs} requirements.`);
