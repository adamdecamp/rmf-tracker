// Rebuilds the bundled OMB M-22-09 profile in data/profiles from OMB's PDF of the memorandum:
//   node scripts/convert-omb-m22-09.mjs M-22-09.pdf data/profiles
// The PDF is https://www.whitehouse.gov/wp-content/uploads/2022/01/M-22-09.pdf. It is tagged, so it is read with
// scripts/pdf-tagged.mjs: footnotes (set smaller than the body) and the footnote marks are left out, and a paragraph
// that runs onto the next page, or around a link, is rejoined.
// The profile is Section III (Actions), as the memorandum lays it out: Section III is a heading whose text is its
// introduction and the five strategic goals; each of A. Identity … E. Data is a heading whose text is its Vision,
// over its numbered Actions (III.A Action 1 …, with their bullets) and its numbered discussion subsections
// (III.A.1 Enterprise-wide identity systems …); F. OMB Policy Alignment is a heading, its introduction its text, over
// its four subsections.
// Sections I and II (overview and summary) and the appendixes (references and the task matrix, which restates the
// actions with their deadlines) are left out.
// Checks: the pillars run A to F, each list's numbers run 1, 2, 3 …, every letter of Section III's body text lands in
// the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfBlocks, joinLines } from "./pdf-tagged.mjs";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 50, requirements: 43 };
const PILLARS = ["Identity", "Devices", "Networks", "Applications and Workloads", "Data", "OMB Policy Alignment"];
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-omb-m22-09.mjs <M-22-09.pdf> <output folder>"); process.exit(1); }
const problems = [];
const all = pdfBlocks(pdf);
const t = (b) => joinLines(b.lines).replace(/\s+/g, " ").trim();
if (!all.some((b) => t(b) === "January 26, 2022") || !all.some((b) => /^SUBJECT: Moving the U\.S\. Government Toward Zero Trust Cybersecurity Principles$/.test(t(b)))) problems.push("This isn't M-22-09 of January 26, 2022.");
const from = all.findIndex((b) => t(b) === "III. ACTIONS"), to = all.findIndex((b) => t(b) === "ATTACHMENTS");
if (from < 0 || to < from) { console.error("Section III not found."); process.exit(1); }

// Body paragraphs (footnotes are set below 11 pt), with a paragraph split by a page break or a link rejoined.
// A heading ends without a stop too, so it never takes the next page's first paragraph.
const heading = (x) => /^(Vision|Actions|[A-F]\.\s*\S.{0,40}|\d+\.\s+.{1,80})$/.test(x) && !/[.:]$/.test(x);
const paras = [];
let joinNext = false;
for (const b of all.slice(from + 1, to)) {
  if (b.size < 11) continue;
  const s = t(b);
  const prev = paras.at(-1);
  if (prev && (joinNext || b.tag === "Span" || (b.page > prev.page && !/[.:;?!”")]$/.test(prev.text) && !heading(prev.text)))) {
    prev.text = /\S-$/.test(prev.text) ? prev.text + s : `${prev.text} ${s}`;
    prev.page = b.page;
    joinNext = b.tag === "Span";
    continue;
  }
  paras.push({ text: s, page: b.page });
  joinNext = false;
}

const rows = [{ id: "III", parent: "", title: "Actions", text: "", type: "Domain" }];
const intro = [];
let pillar = null, mode = "intro", cur = null, n = 0;
const PILLAR = /^([A-F])\.\s*(.+)$/, NUM = /^(\d+)\.\s+(.+)$/;
for (const p of paras) {
  const pm = PILLAR.exec(p.text);
  if (pm && PILLARS.includes(pm[2])) {
    const k = PILLARS.indexOf(pm[2]);
    if (pm[1] !== "ABCDEF"[k] || (pillar ? "ABCDEF".indexOf(pillar.letter) + 1 : 0) !== k) problems.push(`Pillar ${pm[1]}. ${pm[2]} out of order.`);
    pillar = { letter: pm[1], row: { id: `III.${pm[1]}`, parent: "III", title: pm[2], text: "", type: "Domain" } };
    rows.push(pillar.row);
    mode = pm[1] === "F" ? "discussion" : "pillar"; cur = null; n = 0;
    continue;
  }
  if (!pillar) { intro.push(p.text); continue; }
  if (p.text === "Vision" && mode === "pillar") { mode = "vision"; continue; }
  if (p.text === "Actions" && mode === "vision") { mode = "actions"; n = 0; cur = null; continue; }
  const nm = NUM.exec(p.text);
  if (mode === "vision") { pillar.row.text += (pillar.row.text ? "\n" : "") + p.text; continue; }
  if (mode === "actions" && nm && Number(nm[1]) === 1 && n > 0 && nm[2].length <= 80 && !/[.:]$/.test(nm[2])) { mode = "discussion"; n = 0; }
  if (mode === "actions" && nm && Number(nm[1]) === n + 1) {
    n++;
    cur = { id: `III.${pillar.letter} Action ${n}`, parent: pillar.row.id, title: "", text: nm[2], type: "Requirement" };
    rows.push(cur);
    continue;
  }
  // A discussion subsection's heading: the next number and a short title ("1. Enterprise-wide identity systems").
  if (mode === "discussion" && nm && Number(nm[1]) === n + 1 && nm[2].length <= 80 && !/[.:]$/.test(nm[2])) {
    n++;
    cur = { id: `III.${pillar.letter}.${n}`, parent: pillar.row.id, title: nm[2], text: "", type: "Requirement" };
    rows.push(cur);
    continue;
  }
  if (!cur && pillar.letter === "F") { pillar.row.text += (pillar.row.text ? "\n" : "") + p.text; continue; }
  if (!cur) { problems.push(`Text outside an item in ${pillar.row.id}: ${p.text.slice(0, 60)}`); continue; }
  cur.text += (cur.text ? "\n" : "") + p.text;
}
rows[0].text = intro.join("\n");
for (const r of rows) if (r.type === "Requirement" && !r.text) problems.push(`${r.id} has no text.`);

// Every letter of Section III's body (its tagged blocks at body size), in order, lands in the profile. Letters only:
// the footnote marks are digits, which the tags set apart from the text.
const letters = (x) => x.replace(/[^\p{L}]/gu, "").toLowerCase();
const want = letters(all.slice(from + 1, to).filter((b) => b.size >= 11).map(t).join(""));
let got = rows[0].text;
for (const r of rows.slice(1)) {
  if (/^III\.[A-F]$/.test(r.id)) got += r.id.at(-1) + r.title + (r.id === "III.F" ? r.text : `Vision${r.text}Actions`);
  else got += r.title + r.text;
}
if (letters(got) !== want) {
  const a = letters(got);
  let i = 0; while (i < a.length && a[i] === want[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${a.slice(i, i + 60)}" vs PDF "${want.slice(i, i + 60)}".`);
}

const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "omb-m-22-09.csv"), csv(rows));
console.log(`omb-m-22-09.csv: ${rows.length} rows, ${reqs} requirements.`);
