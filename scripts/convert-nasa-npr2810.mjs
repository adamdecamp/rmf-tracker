// Rebuilds the bundled NASA NPR 2810.1F profile in data/profiles from the NODIS Library PDF:
//   node scripts/convert-nasa-npr2810.mjs N_PR_2810_001F_.pdf data/profiles
// The PDF is https://nodis3.gsfc.nasa.gov/npg_img/N_PR_2810_001F_/N_PR_2810_001F_.pdf (NPR 2810.1F with Change 1 of
// 09/04/2024). It has no tags, so it is read with poppler's pdftotext -layout (poppler-utils), one line at a time,
// with each page's running header ("NPR 2810.1F -- Chapter2 … Page 16 of 78") and NODIS footer left out.
// The NPR numbers its text Chapter 2 → 2.1 (section) → 2.1.2 (subsection) → 2.1.2.1 (paragraph), and lists a. b. …
// and (1) (2) … inside a paragraph. The profile is Chapters 1 to 6 in that numbering: chapters, sections and
// subsections are headings, and each numbered paragraph is a requirement, with its lists in its text, one per line.
// A subsection's heading is its title, or its text when it is a sentence (2.1.8). A subsection whose text isn't
// numbered (3.4.9) is a requirement under its heading.
// Checks: every number is the next one at its level or the first below the one before it, no line in Chapters 1 to
// 6 is left over, every letter and digit of those chapters lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { chapters: 6, rows: 292, requirements: 178 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-nasa-npr2810.mjs <N_PR_2810_001F_.pdf> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
const problems = [];
if (!/NPR 2810\.1F/.test(raw) || !/Effective Date: January 03, 2022/.test(raw) || !/09\/04\/2024 Updated with administrative changes/.test(raw)) problems.push("This isn't NPR 2810.1F with Change 1 (09/04/2024).");

// Lines, without page furniture.
const FURNITURE = [
  /^NPR 2810\.1F -- \S*\s+(?:incorporated into a contract.*)?Page \d+ of \d+$/,
  /^NPR 2810\.1F --\s*$/, /^ChangeHistory\s/, /This document does not bind the public/, /incorporated into a contract\. This document is uncontrolled/,
  /the NASA Online Directives Information System \(NODIS\) Library to verify/, /this is the correct version before use: https:\/\/nodis3\.gsfc\.nasa\.gov/,
];
const lines = raw.replace(/\f/g, "\n").split("\n").map((l) => l.trim()).filter((l) => l && !FURNITURE.some((re) => re.test(l)));
const from = lines.findIndex((l, i) => l === "Chapter 1. Introduction" && i > lines.indexOf("Appendix E Requirements Matrix with respect to system"));
const to = lines.indexOf("Appendix A Definitions", from);
if (from < 0 || to < 0) problems.push("Chapters 1 to 6 not found.");
const body = lines.slice(from, to);

// Items in document order: { id, level (0 chapter … 3 paragraph), title, lines }.
const items = [];
const NUM = /^(\d+(?:\.\d+){1,3}) (.*)$/;
for (const l of body) {
  let m = /^Chapter (\d+)\. (.+)$/.exec(l);
  if (m) { items.push({ id: `Chapter ${m[1]}`, num: [Number(m[1])], level: 0, title: m[2], lines: [] }); continue; }
  m = NUM.exec(l);
  if (m) {
    const num = m[1].split(".").map(Number), prev = items.at(-1);
    // A number must be the next sibling of an item above, or the first child of the item before it.
    const fits = (p) => num.length === p.length + 1 ? num.slice(0, -1).join(".") === p.join(".") && num.at(-1) === 1
      : num.length <= p.length && num.slice(0, -1).join(".") === p.slice(0, num.length - 1).join(".") && num.at(-1) === p[num.length - 1] + 1;
    if (prev && fits(prev.num)) { items.push({ id: m[1], num, level: num.length - 1, title: "", lines: [m[2]] }); continue; }
    if (prev?.level < 3 || !/^\d/.test(l)) problems.push(`Out of order: ${l.slice(0, 60)}`);
  }
  if (!items.length) { problems.push(`Text before Chapter 1: ${l.slice(0, 60)}`); continue; }
  items.at(-1).lines.push(l);
}
// A paragraph's lines: a list item (a. … or (1) …) starts a new line; any other line continues the one before.
const LIST = /^(?:[a-z]\.|\(\d+\)|\([a-z]\)) /;
const textOf = (ls) => ls.reduce((acc, l, i) => (i && LIST.test(l) ? `${acc}\n${l}` : acc ? `${acc} ${l}` : l), "").trim();

const rows = [];
let got = "";
const want = body.join(" ");
for (const [i, it] of items.entries()) {
  const parent = it.level === 0 ? "" : it.level === 1 ? `Chapter ${it.num[0]}` : it.num.slice(0, -1).join(".");
  const kids = items[i + 1]?.level > it.level;
  const t = textOf(it.lines);
  if (it.level === 0) { rows.push({ id: it.id, parent, title: it.title, text: t, type: "Domain" }); got += `Chapter ${it.num[0]}. ${it.title} ${t}`; continue; }
  if (it.level < 3 && kids) {
    const sentence = t.length > 120 || /[.:]$/.test(t);
    rows.push({ id: it.id, parent, title: sentence ? "" : t, text: sentence ? t : "", type: "Domain" });
  } else if (it.level < 3) {
    // A subsection with unnumbered text (3.4.9): its heading line is the title.
    if (it.lines.length < 2) problems.push(`${it.id} has no text.`);
    rows.push({ id: it.id, parent, title: it.lines[0], text: textOf(it.lines.slice(1)), type: "Requirement" });
  } else {
    rows.push({ id: it.id, parent, title: "", text: t, type: "Requirement" });
  }
  got += `${it.id} ${t}`;
}
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
if (an(got) !== an(want)) {
  const a = an(got), b = an(want);
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${a.slice(i, i + 60)}" vs PDF "${b.slice(i, i + 60)}".`);
}
const chapters = rows.filter((r) => !r.parent).length, reqs = rows.filter((r) => r.type === "Requirement").length;
if (chapters !== COUNTS.chapters || rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${chapters} chapters, ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.chapters}, ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "nasa-npr2810-1f.csv"), csv(rows));
console.log(`nasa-npr2810-1f.csv: ${rows.length} rows, ${reqs} requirements.`);
