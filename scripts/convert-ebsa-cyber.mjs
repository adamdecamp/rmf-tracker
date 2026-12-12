// Rebuilds the bundled EBSA Cybersecurity Program Best Practices profile in data/profiles from the Department of
// Labor's PDF:
//   node scripts/convert-ebsa-cyber.mjs <best-practices.pdf> data/profiles
// The PDF is "Cybersecurity Program Best Practices" from the Employee Benefits Security Administration (EBSA), U.S.
// Department of Labor, the six-page 2024 update (PDF created September 2024). Reads it with poppler's pdftotext -layout
// (poppler-utils), leaving out the page numbers and the running footer ("CYBERSECURITY PROGRAM BEST PRACTICES   5").
//
// The profile is the twelve numbered best practices, each a requirement with the number as printed (1 … 12), titled
// with its heading as printed in the body ("A Formal, Well Documented Cybersecurity Program"; a heading can run over
// two lines, to its full stop or a blank line), its text the paragraphs under it, one line per paragraph and per bullet, with the document's own markers
// (•, », and the numbered list under practice 1's last bullet). The introduction (with its one-line summary of each
// practice) and the "Additional Resources" list at the end are left out.
// Checks: twelve practices numbered 1 to 12 in order, the summary list in the introduction numbers the same twelve,
// every letter and digit of the practices lands in the profile, and no footer text is left in.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-ebsa-cyber.mjs <best-practices.pdf> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 1 << 26 }).toString("utf8");
if (!/EMPLOYEE BENEFITS SECURITY ADMINISTRATION UNITED STATES DEPARTMENT OF LABOR/.test(raw) || !/CYBERSECURITY PROGRAM BEST PRACTICES/.test(raw)) { console.error("This doesn't look like EBSA's Cybersecurity Program Best Practices."); process.exit(1); }
const problems = [];
const FOOT = /^\s*(CYBERSECURITY PROGRAM BEST PRACTICES\s+)?\d\s*$/;
const rawLines = raw.split("\f").flatMap((p) => p.split("\n")).filter((l) => !FOOT.test(l));
const lines = rawLines.map((l) => l.trim());

// ---- The summary list in the introduction ----
const summary = [];
let i = lines.findIndex((l) => /^1\.\s+Have a formal, well documented cybersecurity program\.$/.test(l));
for (; i >= 0 && i < lines.length && !/^1\. A Formal/.test(lines[i]); i++) { const m = /^(\d+)\.\s+/.exec(lines[i]); if (m) summary.push(Number(m[1])); }
if (summary.join(",") !== "1,2,3,4,5,6,7,8,9,10,11,12") problems.push(`Summary list: ${summary.join(",")}`);

// ---- Practices ----
const start = lines.findIndex((l) => /^1\. A Formal, Well Documented Cybersecurity Program\.$/.test(l));
const end = lines.findIndex((l) => /^Additional Resources:$/.test(l));
const rows = [];
let cur = null, inHead = false, para = null;
for (let k = start; k < end; k++) {
  const l = lines[k];
  const h = /^(\d+)\.\s+(\S.*)$/.exec(l);
  // A practice's heading: the next number, at the margin, after a blank line (the numbered list in practice 1 is indented).
  if (h && Number(h[1]) === (cur ? Number(cur.id) + 1 : 1) && (k === start || !lines[k - 1]) && /^\s?\d/.test(rawLines[k])) {
    cur = { id: h[1], parent: "", title: h[2], text: [], type: "Requirement" };
    rows.push(cur); inHead = !/\.$/.test(h[2]); para = null; continue;
  }
  if (!l) { inHead = false; para = null; continue; }
  if (inHead) { cur.title += " " + l; inHead = !/\.$/.test(l); continue; }
  if (/^[•»]\s/.test(l) || (/^\d+\.\s/.test(l) && cur.id === "1")) { para = [l.replace(/^([•»])\s+/, "$1 ")]; cur.text.push(para); continue; }
  // A line at the margin after a bullet, or after a line ending in a colon, starts a paragraph (practice 1 has no blank
  // lines between its paragraphs).
  const margin = !/^\s{2}/.test(rawLines[k]);
  if (!para || (margin && /^[•»\d]/.test(para[0])) || /:$/.test(para.at(-1))) { para = [l]; cur.text.push(para); continue; }
  para.push(l);
}
for (const r of rows) {
  r.title = r.title.replace(/\.$/, "");
  r.text = r.text.map((p) => p.reduce((s, l) => (/\S-$/.test(s) && !/^(and|or)\s/.test(l) ? s + l : s + " " + l))).join("\n");
}

// ---- Checks ----
if (rows.map((r) => r.id).join(",") !== "1,2,3,4,5,6,7,8,9,10,11,12") problems.push(`Practices: ${rows.map((r) => r.id).join(",")}`);
const letters = (s) => [...s.replace(/[^A-Za-z0-9]/g, "")].sort().join("");
const src = lines.slice(start, end).join(" ").replace(/\b(\d+)\.\s/g, " ");
const got = rows.map((r) => `${r.title} ${r.text}`).join(" ").replace(/\b(\d+)\.\s/g, " ");
if (letters(src) !== letters(got)) problems.push("The practices' letters and digits don't all land in the profile");
for (const r of rows) if (/CYBERSECURITY PROGRAM BEST PRACTICES/.test(r.text)) problems.push(`${r.id}: footer text left in`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "dol-ebsa-cyber-best-practices.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.length} requirements.`);
