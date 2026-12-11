// Rebuilds the bundled EPA CIO 2150.6 profile in data/profiles from EPA's PDF of the directive:
//   node scripts/convert-epa-2150-6.mjs information_security_policy.pdf data/profiles
// The PDF is the one EPA's "Information Security Policy" page links for IT/IM Directive CIO 2150.6, Information
// Security Policy (digitally signed by the CIO on 2024-02-01):
// https://www.epa.gov/system/files/documents/2024-02/information_security_policy.pdf
// It is read with poppler's pdftotext -layout (poppler-utils), one line at a time, with the running heads and page
// footers left out. The directive's eleven numbered sections each become one requirement, ID the section number and
// title as printed (1 PURPOSE …), except 8 DEFINITIONS; the signature block and Appendix A (acronyms) are left out.
// Text is kept as written, with a line per paragraph and per bullet (• and o).
// Checks: the sections run 1 to 11, every letter and digit of them lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 10, requirements: 10 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-epa-2150-6.mjs <CIO 2150.6 PDF> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 16 << 20 }).toString("utf8");
const problems = [];
if (!/Directive No: CIO 2150\.6/.test(raw) || !/Date: 2024\.02\.01/.test(raw)) problems.push("This isn't CIO 2150.6 as signed on 2024-02-01.");
const FURNITURE = [/^IT\/IM DIRECTIVE$/, /^POLICY$/, /^Information Security Policy$/, /^Directive No: CIO 2150\.6$/, /^Page \d of 6$/,
  /^Note: IT\/IM directives are reviewed annually/, /^Form Rev\. 03\/07\/2023$/, /^Issued by the EPA Chief Information Officer,$/, /^Pursuant to Delegation 1-19$/];
const lines = raw.replace(/\f/g, "\n").split("\n").map((l) => l.trim());
const from = lines.findIndex((l) => /^1\.\s+PURPOSE$/.test(l));
const to = lines.findIndex((l) => /^Digitally signed by/.test(l));
if (from < 0 || to < from) { console.error("Sections 1 to 11 weren't found."); process.exit(1); }
const rows = [];
let cur = null, n = 0, blank = false, skip = false, want = "";
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
for (const l of lines.slice(from, to)) {
  if (!l) { blank = true; continue; }
  if (FURNITURE.some((re) => re.test(l))) continue;
  // Section 8's footnote (on page 4) is left out with the section.
  if (skip && /^(1 The terms continuous|assessed and analyzed at a frequency|protect agency information\.)/.test(l)) continue;
  want += l;
  const m = /^(\d+)\.\s+([A-Z][A-Z ()]+)$/.exec(l);
  if (m && Number(m[1]) === n + 1) {
    n++; skip = n === 8; blank = false;
    cur = { id: String(n), parent: "", title: m[2], lines: [], type: "Requirement" };
    if (!skip) rows.push(cur);
    continue;
  }
  if (!skip) {
    const prev = cur.lines.at(-1);
    if (prev === undefined || (blank && /[.:;)]$/.test(prev)) || /^[•o] /.test(l)) cur.lines.push(l.replace(/^([•o])\s+/, "$1 "));
    else cur.lines[cur.lines.length - 1] = /\S-$/.test(prev) && /^[a-z\d]/.test(l) ? prev + l : `${prev} ${l}`;
  }
  blank = false;
}
if (n !== 11) problems.push(`Sections end at ${n}, not 11.`);
for (const r of rows) { r.text = r.lines.join("\n"); delete r.lines; }
const profileText = an(rows.map((r) => r.id + r.title + r.text).join(""));
const wanted = an(want.replace(/8\.\s+DEFINITIONS.*?(?=9\.\s+WAIVERS)/s, ""));
if (profileText !== wanted) problems.push("Text check failed: the profile's text differs from Sections 1 to 7 and 9 to 11.");
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "epa-cio-2150-6.csv"), csv(rows));
console.log(`epa-cio-2150-6.csv: ${rows.length} rows, ${reqs} requirements.`);
