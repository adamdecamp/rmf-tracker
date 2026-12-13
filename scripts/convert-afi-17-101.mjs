// Rebuilds the bundled AFI 17-101 profile (catalog entry dafi-17-101) in data/profiles from the Air Force's PDF of the
// instruction (Air Force e-Publishing, https://www.e-publishing.af.mil/):
//   node scripts/convert-afi-17-101.mjs <afi17-101.pdf> data/profiles [--report]
// The PDF is Air Force Instruction 17-101, "Risk Management Framework (RMF) for Air Force Information Technology (IT),"
// 6 February 2020, "There are no releasability restrictions on this publication." Reads it with poppler's
// pdftotext -layout (poppler-utils), leaving out the running header at the top of each page
// ("AFI17-101 6 FEBRUARY 2020" with the page number on either side).
//
// The profile, numbered as the instruction numbers it:
//   1 … 9      The chapters (Chapter 1, Program Overview …), titled as printed.
//   1.1 …      Their paragraphs, titled with the headings the table of contents gives them ("Purpose").
//   1.1.1 …    Sub-paragraphs (and 3.18.1.1 …), titled with their title-case lead where they have one ("PIT.").
// A paragraph with sub-paragraphs under it is a heading holding its own text; the others are requirements. A line of a
// paragraph that starts with "NOTE:" starts a new line of its text. A heading with no title of its own is titled with its
// whole sentence ("The minimum set of documentation … consists of").
// Table 3.1 (AF RMF Appointment Matrix) goes in the text of 3.17, the paragraph before it, after a line with its
// caption: one row per line, each cell labeled with its column heading as printed, then the table's two notes. (The
// table's notes carry list numbers drawn at under 1 point; they're left out. The "+" drawn above the ISSM row on
// page 18 is ISSM's superscript, as its position in the PDF shows: "ISSM*+".) Figures 1.1 and 4.1 are pictures: their
// captions alone are kept, in the paragraphs before them (1.1.4 and 4.1.2). The front matter, the summary of changes, the table of contents, the
// signature block and Attachment 1 (glossary of references and supporting information) are left out.
// Checks: every page has the running header, each list is numbered in order, every chapter and paragraph in the table
// of contents is found, and the counts below. --report lists the line-end hyphens that were kept and the titles.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { lead, csv, sectionTitle } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-afi-17-101.mjs <afi17-101.pdf> <output folder> [--report]"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
if (!/AIR FORCE INSTRUCTION 17-101/.test(raw) || !/^\s+6 FEBRUARY 2020$/m.test(raw) || !/RISK MANAGEMENT FRAMEWORK/.test(raw)) { console.error("This doesn't look like AFI 17-101 (6 February 2020)."); process.exit(1); }

const problems = [], hyphens = [];
const HEADER = /^\s*(\d+\s+)?AFI17-101 6 FEBRUARY 2020(\s+\d+)?$/;
const PAGE = "\f";
const lines = [];
raw.split("\f").forEach((page, p) => {
  const L = page.split("\n").map((l) => l.replace(/\s+$/, ""));
  while (L.length && !L.at(-1)) L.pop();
  if (!L.length) return;
  if (p > 0) {
    const a = L.findIndex((l) => l);
    if (HEADER.test(L[a])) L.splice(0, a + 1); else problems.push(`page ${p + 1}: no running header`);
    while (L.length && !L[0]) L.shift();
    while (lines.length && !lines.at(-1)) lines.pop();
    lines.push(PAGE);
  }
  lines.push(...L);
});

const find = (re, from = 0) => { const i = lines.findIndex((l, j) => j >= from && re.test(l)); if (i < 0) problems.push(`Couldn't find ${re}`); return i; };

// ---- Table of contents: chapter titles and paragraph headings ----
const tocFrom = find(/^Chapter 1—PROGRAM OVERVIEW/), tocTo = find(/^Attachment 1—GLOSSARY/);
const chapterTitles = new Map(), headings = new Map();
{
  const toc = lines.slice(tocFrom, tocTo + 1).filter((l) => l && l !== PAGE);
  for (let i = 0; i < toc.length; i++) {
    let m;
    if ((m = /^Chapter (\d+)—(.*?)(?:\s{2,}\d+)?$/.exec(toc[i]))) {
      let t = m[2].trim();
      // Chapter 9's title runs on to a second line.
      if (!/\s{2,}\d+$/.test(toc[i]) && toc[i + 1] && /^\s+[A-Z][A-Z ()]+\s{2,}\d+$/.test(toc[i + 1])) t += " " + toc[++i].trim().replace(/\s{2,}\d+$/, "");
      chapterTitles.set(m[1], t);
    } else if ((m = /^\s+(\d+\.\d+)\.\s+(.*)$/.exec(toc[i]))) {
      let t = m[2];
      // A heading that runs on to a second line ("3.1. Secretary of the Air Force (SAF), … Officer" / "(SAF/CN). …").
      if (!/\.{3,}|\s{2,}\d+$/.test(t) && toc[i + 1] && /^\s{8,}\S/.test(toc[i + 1]) && !/^\s+\d+\.\d+\./.test(toc[i + 1])) t += " " + toc[++i].trim();
      t = t.replace(/\s*\.{3,}.*$/, "").replace(/\s{2,}\d+$/, "").trim();
      headings.set(m[1], t);
    }
  }
}
if (chapterTitles.size !== 9) problems.push(`Table of contents: ${chapterTitles.size} chapters, expected 9`);

// "RMF ROLES AND RESPONSIBILITIES" → "RMF Roles and Responsibilities": the acronyms stay in capitals.
const ACRONYMS = new Set(["RMF", "AF", "IT", "ATC", "FIAR"]);
const chapterTitle = (t) => sectionTitle(t).split(" ").map((w, k) => (ACRONYMS.has(t.split(" ")[k].replace(/[()]/g, "")) ? t.split(" ")[k] : w)).join(" ");

// ---- Body ----
const body = find(/^\s+Chapter 1$/, tocTo);
const end = find(/^\s+WILLIAM E\. MARION, II, SES$/, body);

// Table 3.1, read by column: a row starts at a line with text under both Role and Appointed/ Identified By; the
// columns start where the row's cells start on each page (they move on page 18).
function table31(from, to) {
  const out = [];
  let cols = null, row = null, pendingRole = "", notes = [];
  const HEAD = ["Role", "Appointed/ Identified By", "Rank Minimum", "Reference(s)"];
  const cells = (l) => cols.map((c, k) => l.slice(c, cols[k + 1] ?? undefined).trim());
  for (let i = from; i < to; i++) {
    const l = lines[i];
    if (!l || l === PAGE) { if (l === PAGE) cols = null; continue; }
    // The notes' list numbers are drawn at under 1 point ("1.", or "2." on the note's own line); they're left out.
    const t = l.trim().replace(/^\d\.(\s+|$)/, "");
    if (!t) continue;
    if (/^Rank$|^Minimum$/.test(t) || /^Role\s+Appointed\/ Identified By\s+Reference\(s\)$/.test(t)) continue;
    if (/^[*+] Denotes /.test(t)) { notes.push(t); continue; }
    if (t === "+" && /^\s{3,12}\+$/.test(l)) { pendingRole = "+"; continue; }
    if (!cols) {
      // The first row on the page: four cells separated by runs of spaces.
      const starts = [...l.matchAll(/(?:^\s*|\s{2,})(\S)/g)].map((m) => m.index + m[0].length - 1);
      if (starts.length !== 4) { problems.push(`Table 3.1: can't find the columns at line ${i + 1}: ${t}`); return { lines: [], notes }; }
      cols = starts.map((s, k) => (k ? s - 1 : 0));
    }
    const c = cells(l);
    if (c[0] && c[1]) {
      if (row) out.push(row);
      row = c.map((x) => [x]);
      if (pendingRole) { row[0][0] += pendingRole; pendingRole = ""; }
    } else if (row) c.forEach((x, k) => { if (x) row[k].push(x); });
    else problems.push(`Table 3.1: text before the first row: ${t}`);
  }
  if (row) out.push(row);
  return { lines: out.map((r) => r.map((c, k) => `${HEAD[k]}: ${joinLines(c)}`).join("; ")), notes };
}

function joinLines(ls) {
  let s = "";
  for (const raw of ls) {
    const l = raw.replace(/\s{2,}/g, " ");
    if (!s) { s = l; continue; }
    if (/^NOTE:/.test(l)) { s += "\n" + l; continue; }
    // A URL broken across lines (".../FM%20Control%20Implemen" / "tation%20Guidance.xlsx") joins without a space.
    if (/https?:\/\/\S+$/.test(s) && !/\s/.test(l)) { s += l; continue; }
    if (/\S-$/.test(s)) { hyphens.push(`${s.split(/\s/).at(-1)}${l.split(" ")[0]}`); s += l; continue; }
    s += " " + l;
  }
  return s;
}

// Items: "1.1. Purpose. …", "   1.1.1. …". A numbered line starts an item only if its number comes next in order.
const ITEM = /^(\d+(?:\.\d+)+)\.\s+(?=\S)/;
const chapters = [];
let chapter = null, stack = [], cur = null;
const tableFrom = find(/^Table 3\.1\. AF RMF Appointment Matrix\.$/, body), tableTo = find(/^3\.18\. Cybersecurity Forums\./, tableFrom);
let paraBreak = false;
function addLine(t) {
  if (!cur) { problems.push(`line before the first paragraph: ${t}`); return; }
  if (paraBreak && cur.lines.length) cur.lines.push("\n");
  paraBreak = false;
  cur.lines.push(t);
}
for (let i = body; i < end; i++) {
  const l = lines[i];
  if (i === tableFrom) {
    const { lines: rowsT, notes } = table31(i + 1, tableTo);
    cur.extra.push("Table 3.1. AF RMF Appointment Matrix.", ...rowsT, ...notes);
    i = tableTo - 1;
    continue;
  }
  if (l === PAGE) continue;
  const t = l.trim();
  if (!t) { paraBreak = true; continue; }
  let m;
  if ((m = /^\s+Chapter (\d+)$/.exec(l))) {
    const n = m[1];
    if (Number(n) !== chapters.length + 1) problems.push(`Chapter ${n} out of order`);
    // The chapter's title, printed in capitals on the lines after it.
    let j = i + 1, title = [];
    while (j < end && (!lines[j].trim() || /^\s+[A-Z][A-Z ()]+$/.test(lines[j]))) { if (lines[j].trim()) title.push(lines[j].trim()); j++; }
    if (title.join(" ") !== chapterTitles.get(n)) problems.push(`Chapter ${n}: title "${title.join(" ")}" isn't the contents' "${chapterTitles.get(n)}"`);
    chapter = { label: n, title: chapterTitle(chapterTitles.get(n) ?? title.join(" ")), children: [] };
    chapters.push(chapter);
    stack = [chapter]; cur = null; i = j - 1;
    continue;
  }
  if ((m = /^Figure (\d+\.\d+)\. (.*)$/.exec(t))) { cur.extra.push(t); continue; }
  if ((m = ITEM.exec(t))) {
    const parts = m[1].split(".");
    if (parts[0] === chapter.label) {
      const depth = parts.length - 1; // 1 for 1.1, 2 for 1.1.1 …
      const parent = stack[depth - 1];
      const last = Number(parts.at(-1));
      const prefix = parts.slice(0, -1).join(".");
      if (parent && (parent.id ?? parent.label) === prefix && last === parent.children.length + 1) {
        const item = { id: m[1], level: depth, lines: [], extra: [], children: [], line: i + 1 };
        parent.children.push(item);
        stack.length = depth; stack[depth] = item;
        cur = item; paraBreak = false;
        cur.lines.push(t.slice(m[0].length));
        continue;
      }
    }
    problems.push(`line ${i + 1}: ${m[1]} out of order; kept as text`);
  }
  addLine(t);
}

// ---- Rows ----
const rows = [];
const textOf = (n) => {
  const out = [];
  let buf = [];
  for (const l of n.lines) { if (l === "\n") { if (buf.length) out.push(joinLines(buf)); buf = []; } else buf.push(l); }
  if (buf.length) out.push(joinLines(buf));
  return [...out, ...n.extra].join("\n");
};
const titles = [];
function emit(n, parent) {
  let text = textOf(n), title = "";
  if (n.level === 1) {
    const h = headings.get(n.id);
    if (!h) problems.push(`${n.id}: not in the table of contents`);
    else {
      const flat = text.replace(/\s+/g, " ");
      if (!flat.startsWith(h)) problems.push(`${n.id}: text doesn't start with its heading "${h}"`);
      else {
        // The heading as printed, without its full stop ("Purpose.") or its colon ("Note:"); the text keeps its own line
        // breaks after it.
        title = h.replace(/[.:]$/, "");
        text = text.slice(Math.max(0, text.length - (flat.length - h.length))).replace(/^\s+/, "");
      }
    }
  } else ({ title, text } = lead(text));
  // A heading with no title-case lead ("The minimum set of documentation … consists of:") is titled with its whole
  // sentence, as the other directive converters do.
  if (n.children.length && !title && text.length <= 160 && !text.includes("\n")) { title = text.replace(/[.:]$/, ""); text = ""; }
  titles.push(`${n.id}  ${title}`);
  const id = n.id;
  if (n.children.length) {
    rows.push({ id, parent, title, text, type: "Domain" });
    for (const c of n.children) emit(c, id);
  } else rows.push({ id, parent, title, text, type: "Requirement" });
}
for (const c of chapters) {
  rows.push({ id: c.label, parent: "", title: c.title, text: "", type: "Domain" });
  for (const p of c.children) emit(p, c.label);
}

// ---- Checks ----
const ids = new Set();
for (const r of rows) {
  if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`);
  if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`);
  if (/AFI17-101 6 FEBRUARY 2020/.test(r.text)) problems.push(`${r.id}: running header left in`);
  if (r.type === "Requirement" && !r.text) problems.push(`${r.id}: requirement without text`);
  if (r.type === "Domain" && !r.title) problems.push(`${r.id}: heading without a title`);
  ids.add(r.id);
}
for (const k of headings.keys()) if (!ids.has(k)) problems.push(`${k} (${headings.get(k)}): in the contents but not found`);
const top = rows.filter((r) => !r.parent).map((r) => r.id).join(",");
if (top !== "1,2,3,4,5,6,7,8,9") problems.push(`Top-level rows: ${top}`);
const reqs = rows.filter((r) => r.type === "Requirement").length;
const EXPECT = 267;
if (reqs !== EXPECT) problems.push(`${reqs} requirements, expected ${EXPECT}`);
if (report) {
  console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h);
  console.log("Titles:"); for (const t of titles) console.log("  " + t);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "dafi-17-101.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${reqs} requirements.`);
