// Rebuilds the bundled AR 25-2 profile in data/profiles from the Army Publishing Directorate's PDF:
//   node scripts/convert-army-ar25-2.mjs <AR_25-2.pdf> data/profiles [--report]
// The PDF is "Army Regulation 25–2, Information Management: Army Cybersecurity" (4 April 2019, administrative
// revision of 16 February 2023), ARN37506-AR_25-2-003-WEB-4.pdf, linked from the regulation's page on
// https://armypubs.army.mil (Details.aspx?PUB_ID=1002626). Its distribution is unrestricted (electronic media only).
// Reads it through scripts/pdf-tagged.mjs: the PDF is tagged, one P per paragraph, so the two-column layout doesn't
// interleave. A link inside a paragraph is its own Span, so a Span and the text after it rejoin the paragraph.
//
// The profile is Chapters 1 to 6, numbered as the regulation numbers them:
//   Chapter 2              each chapter is a heading
//   2–1                    each paragraph is a heading over its lettered subparagraphs, or a requirement if it has none
//   2–1a                   each lettered subparagraph is a requirement; its (1), (a) … stay in its text, one per line
// Paragraph text before the first lettered subparagraph stays with the paragraph. Figures (their captions) are left
// out, as are the appendixes (references, the internal control evaluation) and the glossary.
// A word the PDF splits at a line end with a hyphen is joined the way the regulation writes it elsewhere on one line
// (accordance, cross-domain, NIPRNet); failing that, without the hyphen before a lowercase letter and with it before a
// capital. --report lists each hyphen kept.
// Checks: chapters and paragraphs run in order, each chapter's lettered subparagraphs run a, b, c …, every block
// of Chapters 1 to 6 lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfBlocks } from "./pdf-tagged.mjs";
import { csv } from "./directive-text.mjs";

const COUNTS = { chapters: 6, paragraphs: 81, requirements: 345 };
const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-army-ar25-2.mjs <AR_25-2.pdf> <output folder> [--report]"); process.exit(1); }
const problems = [];
const blocks = pdfBlocks(pdf);
const flat = (b) => b.lines.join(" ");
if (!blocks.some((b) => /Army Regulation 25 *– *2/.test(flat(b))) || !blocks.some((b) => /16 February 2023/.test(flat(b)))) problems.push("This doesn't look like AR 25-2 (administrative revision of 16 February 2023).");

// Chapters 1 to 6: from the body's "Chapter 1" (after the contents) to "Appendix A".
const start = blocks.findIndex((b) => b.size === 11 && flat(b) === "Chapter 1" && b.page > 4);
const end = blocks.findIndex((b, i) => i > start && b.size === 11 && flat(b) === "Appendix A");
if (start < 0 || end < 0) problems.push("Couldn't find Chapters 1 to 6.");
const body = blocks.slice(start, end);

// The words the regulation writes on one line (not at a line end), for telling a compound from a split word.
const words = new Set();
for (const b of blocks) for (const l of b.lines) for (const m of l.matchAll(/[A-Za-z]+(?:-[A-Za-z]+)*/g)) if (m.index + m[0].length < l.length) words.add(m[0].toLowerCase());
const kept = [];
// "accord-" / "ance" joins as "accordance"; "cross-" / "domain" stays "cross-domain" where the regulation writes that
// on one line, as does "NIPR-" / "Net" become "NIPRNet" where it writes that. Otherwise a lowercase continuation
// joins without the hyphen and a capitalized one keeps it.
const join = (lines) => lines.reduce((s, l) => {
  if (!s) return l;
  const m = /([A-Za-z]+)-$/.exec(s), n = /^[A-Za-z]+/.exec(l);
  if (m && n) {
    const solid = (m[1] + n[0]).toLowerCase(), hyph = `${m[1]}-${n[0]}`.toLowerCase();
    const keep = words.has(hyph) && !words.has(solid) ? true : words.has(solid) && !words.has(hyph) ? false : /^[A-Z]/.test(n[0]);
    if (keep) { kept.push(`${m[1]}-${n[0]}`); return s + l; }
    return s.slice(0, -1) + l;
  }
  return `${s} ${l}`;
}, "");

// Paragraphs: a Span (a link) and the block after it rejoin the paragraph they sit in.
const paras = [];
let glue = false;
for (const b of body) {
  if (b.size < 10) continue; // figure captions
  const t = join(b.lines).trim();
  if (!t) continue;
  if ((b.tag === "Span" || glue) && paras.length && !(glue && /^(\(?[a-z0-9]{1,3}[.)]|\d+–\d+\.)\s/.test(t))) {
    const p = paras[paras.length - 1];
    p.t = /^[.,;:)]/.test(t) || /[(/]$/.test(p.t) ? p.t + t : `${p.t} ${t}`;
    glue = b.tag === "Span";
    continue;
  }
  paras.push({ t, size: b.size, page: b.page });
  glue = b.tag === "Span";
}

const rows = [];
let chapter = null, para = null, cur = null, chNo = 0, letter = -1;
const ALPHA = "abcdefghijklmnopqrstuvwxyz";
for (let i = 0; i < paras.length; i++) {
  const { t, size } = paras[i];
  let m;
  if (size === 11 && (m = /^Chapter (\d+)$/.exec(t))) {
    if (+m[1] !== ++chNo) problems.push(`Chapter ${m[1]} follows Chapter ${chNo - 1}.`);
    const title = paras[i + 1]?.size === 11 ? paras[++i].t : "";
    chapter = cur = { id: `Chapter ${m[1]}`, parent: "", title, text: [], type: "Domain" };
    rows.push(chapter); para = null; continue;
  }
  if ((m = /^(\d+)–(\d+)\.\s+(.+)$/.exec(t))) {
    const prev = para ? +para.id.split("–")[1] : 0;
    if (+m[1] !== chNo || +m[2] !== prev + 1) problems.push(`${m[1]}–${m[2]} follows ${para?.id ?? chapter?.id}.`);
    para = cur = { id: `${m[1]}–${m[2]}`, parent: chapter.id, title: m[3], text: [], type: "Requirement" };
    rows.push(para); letter = -1; continue;
  }
  if (para && (m = /^([a-z])\.\s+(.*)$/.exec(t)) && ALPHA.indexOf(m[1]) === letter + 1) {
    letter++;
    cur = { id: `${para.id}${m[1]}`, parent: para.id, title: "", text: [m[2]], type: "Requirement" };
    para.type = "Domain";
    rows.push(cur); continue;
  }
  if (!cur) { problems.push(`Text before the first chapter: ${t.slice(0, 40)}`); continue; }
  cur.text.push(t);
}
if (chNo !== COUNTS.chapters) problems.push(`Found ${chNo} chapters.`);
const outRows = rows.map((r) => ({ id: r.id, parent: r.parent, title: r.title, text: r.text.join("\n"), type: r.type }));
const paraCount = outRows.filter((r) => /^\d+–\d+$/.test(r.id)).length;
const reqs = outRows.filter((r) => r.type === "Requirement").length;
// Every paragraph's letters land in the profile.
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "");
const src = an(paras.map((p) => p.t).join("")), got = an(rows.map((r) => (/^Chapter/.test(r.id) ? r.id + r.title : /^\d+–\d+$/.test(r.id) ? r.id + r.title : r.id.slice(-1)) + r.text.join("")).join(""));
if (src !== got) problems.push("Some text didn't land in the profile.");
if (COUNTS.paragraphs && (paraCount !== COUNTS.paragraphs || reqs !== COUNTS.requirements)) problems.push(`Expected ${COUNTS.paragraphs} paragraphs and ${COUNTS.requirements} requirements, got ${paraCount} and ${reqs}.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
if (report) console.log(`Hyphens kept: ${[...new Set(kept)].join(", ")}`);
fs.writeFileSync(path.join(out, "army-ar25-2.csv"), csv(outRows));
console.log(`army-ar25-2.csv: ${chNo} chapters, ${paraCount} paragraphs, ${reqs} requirements`);
