// Rebuilds the bundled DOI 375 DM 19 profile in data/profiles from the Department of the Interior's PDF of the chapter:
//   node scripts/convert-doi-375-dm-19.mjs 375-dm-19_0.pdf data/profiles
// The PDF is the one the DOI Departmental Manual library links for 375 DM 19, Information Security Program (effective
// 3/21/12, release #3941; the PDF replaced the Word file on 3/3/2021):
// https://www.doi.gov/sites/default/files/elips/documents/375-dm-19_0.pdf
// It is read with poppler's pdftotext -layout (poppler-utils), with the page heads and footers left out.
// The chapter numbers its text 19.1 → A. → (1) → (a); the profile keeps that numbering in the manual's own style
// (19.5, 19.5 A, 19.5 A(2), 19.5 A(2)(a)). A paragraph with paragraphs under it is a heading over them; one with none is
// a requirement. A run-in heading ("19.1 Purpose.", "A. Chief Information Officer (CIO).") becomes the title; the
// lettered paragraphs of 19.8 have none. Appendix A (authorities) and Appendix B (the SP 800-53 family table) are left
// out.
// Checks: each level's numbers run in order, every letter and digit of 19.1 to 19.8 lands in the profile, and the
// counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 39, requirements: 30 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-doi-375-dm-19.mjs <375 DM 19 PDF> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 16 << 20 }).toString("utf8");
const problems = [];
if (!/Effective Date: 3\/21\/12/.test(raw) || !/3\/21\/12 #3941/.test(raw) || !/Chapter 19: Information Security Program/.test(raw)) problems.push("This isn't 375 DM 19 of 3/21/12 (#3941).");
const FURNITURE = [/^375 DM 19$/, /^Page \d of 8$/, /^3\/21\/12 #3941$/, /^Replaces 4\/15\/02 #3397$/];
const all = raw.replace(/\f/g, "\n").split("\n").map((l) => l.trim()).filter((l) => !FURNITURE.some((re) => re.test(l)));
const from = all.findIndex((l) => /^19\.1 Purpose\./.test(l));
const to = all.findIndex((l) => l === "Appendix A");
if (from < 0 || to < from) { console.error("19.1 to 19.8 weren't found."); process.exit(1); }
// Paragraphs: a blank line ends one, unless it stopped mid-sentence at a page break.
const paras = [];
for (const l of all.slice(from, to)) {
  if (!l) { if (paras.at(-1)?.open === false) paras.at(-1).open = true; continue; }
  const p = paras.at(-1);
  const starts = /^(19\.\d+\s|[A-Z]\.\s|\(\d+\)\s|\([a-z]\)\s)/.test(l);
  if (p && (!p.open || (!starts && !/[.:;]$/.test(p.text)))) p.text = /\S-$/.test(p.text) && /^[a-z]/.test(l) ? p.text + l : `${p.text} ${l}`;
  else paras.push({ text: l, open: false });
  paras.at(-1).open = false;
}
const rows = [];
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
let sec = 0, letter = "", num = 0, sub = "";
const byId = new Map();
const add = (id, parent, title, text) => {
  if (byId.has(id)) problems.push(`Duplicate ${id}.`);
  const r = { id, parent, title, text, type: "Requirement" };
  if (parent) byId.get(parent).type = "Domain";
  rows.push(r); byId.set(id, r);
};
// "Title. Text" → [title, text], for a run-in heading of up to 15 words.
const runIn = (s) => { const m = /^(.{1,140}?(?:\([A-Z]+\))?)\.(?:\s+(.*))?$/s.exec(s); return m && m[1].split(/\s+/).length <= 15 && !/\s(is|are|will|must|shall)\s/.test(` ${m[1]} `) ? [m[1], m[2] ?? ""] : ["", s]; };
const next = (c) => String.fromCharCode(c.charCodeAt(0) + 1);
for (const { text } of paras) {
  let m;
  if ((m = /^19\.(\d+)\s+(.*)$/s.exec(text)) && Number(m[1]) === sec + 1) {
    sec++; letter = ""; num = 0; sub = "";
    const [title, body] = /\.\s/.test(m[2]) || /\.$/.test(m[2]) ? runIn(m[2]) : [m[2], ""];
    add(`19.${sec}`, "", title, body);
  } else if ((m = /^([A-Z])\.\s+(.*)$/s.exec(text)) && m[1] === (letter ? next(letter) : "A")) {
    letter = m[1]; num = 0; sub = "";
    const [title, body] = sec === 8 ? ["", m[2]] : runIn(m[2]);
    add(`19.${sec} ${letter}`, `19.${sec}`, title, body);
  } else if ((m = /^\((\d+)\)\s+(.*)$/s.exec(text)) && Number(m[1]) === num + 1 && letter) {
    num++; sub = "";
    add(`19.${sec} ${letter}(${num})`, `19.${sec} ${letter}`, "", m[2]);
  } else if ((m = /^\(([a-z])\)\s+(.*)$/s.exec(text)) && m[1] === (sub ? next(sub) : "a") && num) {
    sub = m[1];
    add(`19.${sec} ${letter}(${num})(${sub})`, `19.${sec} ${letter}(${num})`, "", m[2]);
  } else problems.push(`Unnumbered paragraph: ${text.slice(0, 70)}`);
}
if (sec !== 8) problems.push(`Ends at 19.${sec}, not 19.8.`);
const wanted = an(all.slice(from, to).join(""));
// The profile repeats the section number and letter in each ID; compare against the PDF with each paragraph's own marker only,
// as the PDF prints it.
const got2 = an(rows.map((r) => (r.parent ? r.id.replace(/^19\.\d+ ([A-Z])(\(\d+\))?(\([a-z]\))?$/, (_, a, b, c) => c ?? b ?? a) : r.id) + r.title + r.text).join(""));
if (got2 !== wanted) { let i = 0; while (got2[i] === wanted[i]) i++; problems.push(`Text check failed at ${i}: "${got2.slice(i, i + 50)}" vs "${wanted.slice(i, i + 50)}".`); }
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "doi-375-dm-19.csv"), csv(rows));
console.log(`doi-375-dm-19.csv: ${rows.length} rows, ${reqs} requirements.`);
