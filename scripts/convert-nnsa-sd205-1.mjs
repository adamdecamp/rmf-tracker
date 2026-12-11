// Rebuilds the bundled NNSA SD 205.1 profile in data/profiles from NNSA's PDF of the supplemental directive:
//   node scripts/convert-nnsa-sd205-1.mjs <sd_205_1_cybersecurity.pdf> data/profiles [--report]
// The PDF is "NNSA SD 205.1, Baseline Cybersecurity Program" (approved 7-6-17), published by the National Nuclear
// Security Administration, Office of Information Management and Chief Information Officer. It supplements DOE O 205.1B
// (the Order DOE has since replaced with 205.1D). Read with pdftotext -layout through scripts/directive-text.mjs (the
// PDF has no tags); the running headers (NNSA SD 205.1, 7-6-17, page numbers, "Attachment A", "ATA-1") are left out.
//
// The profile is the directive's requirements, numbered as the directive numbers them:
//   5       Section 5, Requirements: 5.a (the Cybersecurity Program) and its numbered items (5.a(1) …), the
//           requirements 5.b to 5.f, and 5.g (Cybersecurity Program Documentation) and 5.h (Governance) with theirs.
//   CRD     Attachment A, the Contractor Requirements Document: CRD 1 … CRD 8, with lettered items (CRD 3.a) where
//           a paragraph has them.
//   ATD     Attachment D, Incident Management: its reporting criteria and processes (ATD 3.a(1) …) and alerts (ATD 4).
//   ATE     Attachment E, Transmission of Restricted Data over the NNSA Secret Network: its requirements (ATE 3.a …).
// A requirement's sub-items stay in its text, one per line, with the directive's own markers, and the footnote on
// 5.g(3) ends its text as a note. Sections 1 to 4 and 6
// to 9 (purpose, cancellation, applicability, background, responsibilities …), Attachments B (FedRAMP memorandum),
// C (a table of DOE information groups and CNSS 1253 impact levels) and F (INFOCON procedures), and the appendixes
// (definitions, references) are left out.
// Checks: each list is numbered or lettered in order, and the counts below. --report lists each line-end hyphen kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { layoutLines, paragraphs, join, tree, rowsFor, csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-nnsa-sd205-1.mjs <sd_205_1_cybersecurity.pdf> <output folder> [--report]"); process.exit(1); }
// At the top of a page: "NNSA SD 205.1   1", "7-6-17", "2   NNSA SD 205.1", "Attachment A   NNSA SD 205.1",
// "ATA-2   7-6-17", "NNSA SD-205.1   Appendix 1", and "THIS PAGE INTENTIONALLY LEFT BLANK".
const HEADER = [/^\s*(\d+\s+)?NNSA SD[ -]205\.1(\s+(\d+|Attachment [A-F]|Appendix \d))?\s*$/, /^\s*(Attachment [A-F]|Appendix \d)\s+NNSA SD[ -]205\.1\s*$/, /^\s*7-6-17(\s+(AT[A-F]|AP\d)-\d+)?\s*$/, /^\s*(AT[A-F]|AP\d)-\d+\s+7-6-17\s*$/, /^THIS PAGE INTENTIONALLY LEFT BLANK$/];
const { raw, lines, footnotes } = layoutLines(pdf, (l) => HEADER.some((r) => r.test(l)));
if (!/NNSA SD 205\.1/.test(raw) || !/BASELINE CYBERSECURITY PROGRAM/.test(raw) || !/Approved: 7-6-17/.test(raw)) { console.error("This doesn't look like NNSA SD 205.1 (approved 7-6-17)."); process.exit(1); }
const problems = [], hyphens = [];

const find = (re, from = 0) => { const i = lines.findIndex((l, j) => j >= from && re.test(l)); if (i < 0) problems.push(`Couldn't find ${re}`); return i; };
const s5 = find(/^\s*5\.\s+REQUIREMENTS\.\s*$/);
const s6 = find(/^\s*6\.\s+RESPONSIBILITIES\.\s*$/, s5);
const att = Object.fromEntries("ABCDEF".split("").map((x) => [x, find(new RegExp(`^\\s*ATTACHMENT ${x}:`), s6)]));
const app1 = find(/^\s*APPENDIX 1\b/i, att.F);
const parse = (name, from, to) => tree(lines, { name, from, to, problems, hyphens });
// An attachment's introduction: the paragraphs after its title (which may take two lines) and before `to`.
const intro = (from, to) => paragraphs(lines, from + 1, to).map((p) => join(p.lines)).filter((t) => !/^[A-Z0-9 ():,–-]+$/.test(t)).join("\n");
const rows = [];
const opts = (reqLevel) => ({ reqLevel, rows, maxHeading: 250 });

// Section 5: its own row is the "5" heading.
const sec5 = parse("5", s5, s6).children;
if (sec5.length !== 1 || sec5[0].label !== "5") problems.push("Section 5 not found as one item");
else rowsFor(sec5[0], "", () => "5", opts(2));

// Attachment A, the CRD: numbered paragraphs 1 to 8 after its introduction.
const crd1 = find(/^\s*1\.\s+Ensure NNSA information and information assets/, att.A);
rows.push({ id: "CRD", parent: "", title: "Attachment A: Contractor Requirements Document (CRD)", text: intro(att.A + 1, crd1), type: "Domain" });
for (const c of parse("CRD", crd1, att.B).children) rowsFor(c, "CRD", (x) => `CRD ${x.label}`, opts(1));

// Attachment D: Sections 1 (introduction) and 2 (scope) are the heading's text; Sections 3 and 4 are converted.
const d3 = find(/^\s*3\.\s+REPORTING CRITERIA AND PROCESSES\.\s*$/, att.D);
rows.push({ id: "ATD", parent: "", title: "Attachment D: Incident Management", text: intro(att.D, d3), type: "Domain" });
for (const c of parse("ATD", d3, att.E).children) rowsFor(c, "ATD", (x) => `ATD ${x.label}`, opts(2));

// Attachment E: Sections 1 (purpose) and 2 (applicability) are the heading's text; Section 3 is converted.
const e3 = find(/^\s*3\.\s+REQUIREMENTS\.\s*$/, att.E);
rows.push({ id: "ATE", parent: "", title: "Attachment E: Transmission of Restricted Data over the NNSA Secret Network (NSN)", text: intro(att.E + 1, e3), type: "Domain" });
for (const c of parse("ATE", e3, att.F).children) rowsFor(c, "ATE", (x) => `ATE ${x.label}`, opts(1));
if (app1 < 0) problems.push("Couldn't find Appendix 1");

// The directive's one footnote, on "core documents" in 5.g(3), goes at the end of that requirement's text.
const g3 = rows.find((r) => r.id === "5.g(3)");
if (footnotes.length !== 1 || !g3 || !/core documents1 in/.test(g3.text)) problems.push(`Expected one footnote, on 5.g(3): found ${footnotes.length}`);
else { g3.text = g3.text.replace("core documents1 in", "core documents in") + `\nNote: ${footnotes[0].text}`; }

// ---- Checks ----
const ids = new Set();
for (const r of rows) {
  if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`);
  if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`);
  if (r.type === "Domain" && !r.title && !r.text) problems.push(`${r.id}: empty heading`);
  if (r.text.length > 8000) problems.push(`${r.id}: text over the 8,000 characters RAMP keeps`);
  if (/7-6-17|AT[A-F]-\d|NNSA SD 205\.1\s{2,}/.test(r.text)) problems.push(`${r.id}: header text left in`);
  ids.add(r.id);
}
const reqs = rows.filter((r) => r.type === "Requirement");
const counts = Object.fromEntries(["5", "CRD", "ATD", "ATE"].map((p) => [p, reqs.filter((r) => r.id === p || r.id.startsWith(p === "5" ? "5." : p + " ")).length]));
const EXPECT = { "5": 34, CRD: 35, ATD: 17, ATE: 8 };
for (const [k, v] of Object.entries(EXPECT)) if (counts[k] !== v) problems.push(`${k}: ${counts[k]} requirements, expected ${v}`);
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); console.log(counts); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }

const file = path.join(out, "nnsa-sd205-1.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.length - reqs.length} headings, ${reqs.length} requirements (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
