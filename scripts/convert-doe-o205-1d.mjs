// Rebuilds the bundled DOE O 205.1D profile in data/profiles from DOE's official PDF of the Order:
//   node scripts/convert-doe-o205-1d.mjs <205.1D.pdf> data/profiles [--report]
// The PDF is "DOE O 205.1D, Department of Energy Cybersecurity Program" (approved 4-30-2024), published by the U.S.
// Department of Energy's Office of Management in the DOE Directives library: https://www.directives.doe.gov/
// Reads the PDF with poppler's pdftotext -layout (poppler-utils), through scripts/directive-text.mjs: the Order's
// tags split words ("Th e"), so the text is read by line instead, and the running headers and footers
// (DOE O 205.1D, 4-30-2024, page numbers, "Attachment n – …", "Page n-n") are left out.
//
// The profile is the Order's requirements, numbered as the Order numbers them:
//   4       Section 4, Requirements: the NIST CSF functions (4.a Govern … 4.f Recover) and their categories
//           (4.b(1) Asset Management) are headings, and each lettered item under a category (4.b(1)(a) Endpoints)
//           is a requirement. A category with no lettered items is a requirement itself.
//   CRD     Attachment 1, the Contractor Requirements Document: CRD 1.a(1) …
//   VDP     Attachment 2, the Vulnerability Disclosure Program policy and handling procedures: VDP 1.a(1) …
//   NSS     Attachment 3, National Security Systems: NSS 1.a(1) …
//   PED     Attachment 4, Portable Electronic Device Security: PED 1.a(3) … (the Order numbers these from (3))
// In the attachments each numbered item ((1), (2) …) is a requirement, and a lettered item with none is one itself.
// A requirement's sub-items stay in its text, one per line, with the Order's own markers (1, a, i., •). A short
// title-case lead ("Endpoints.", "Warning Banner.") becomes the title. Section 5 (Responsibilities), Attachment 2's
// responsibilities, references and definitions, and Attachments 5 and 6 are left out.
// Checks: each list is numbered or lettered in order (Attachment 4's (3) and (4) are the Order's own), every
// paragraph of each part is used, and the counts below. --report lists each line-end hyphen that was kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { layoutLines, paragraphs as paras, join as joinWith, tree as treeOf, rowsFor, csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-doe-o205-1d.mjs <205.1D.pdf> <output folder> [--report]"); process.exit(1); }
// At the top of a page: "DOE O 205.1D   4", "4-30-2024", "Attachment 1 – CRD, Contractors Only   DOE O 205.1D",
// "4-30-2024   Page 1-3 (and Page 1-4)" and the like.
const HEADER = [/^\s*(\d+\s+)?DOE O 205\.1D(\s+\d+)?\s*$/, /^\s*(4-30-2024\s+)?Page \d+-\d+.*$/, /^\s*4-30-2024\s*$/, /^\s*(DOE O 205\.1D\s+)?Attachment \d+ – .*$/, /^\s*Page \d+-\d+\s+4-30-2024\s*$/];
const { raw, lines } = layoutLines(pdf, (l) => HEADER.some((r) => r.test(l)));
if (!/DOE O 205\.1D/.test(raw) || !/DEPARTMENT OF ENERGY CYBERSECURITY PROGRAM/i.test(raw) || !/4-30-2024/.test(raw)) { console.error("This doesn't look like DOE O 205.1D (4-30-2024)."); process.exit(1); }
const problems = [], hyphens = [];
const paragraphs = (from, to) => paras(lines, from, to);
const join = (ls) => joinWith(ls, hyphens);
const tree = (name, from, to, firstLevel) => treeOf(lines, { name, from, to, firstLevel, problems, hyphens, exempt: (m) => name === "PED" && m.level === 2 });

// ---- Parts ----
const find = (re, from = 0) => { const i = lines.findIndex((l, j) => j >= from && re.test(l)); if (i < 0) problems.push(`Couldn't find ${re}`); return i; };
const s4 = find(/^\s*4\.\s+REQUIREMENTS\. The DOE Cybersecurity Program/);
const s5 = find(/^\s*5\.\s+RESPONSIBILITIES\.\s*$/, s4);
const a = [1, 2, 3, 4, 5].map((n) => find(new RegExp(`^\\s*ATTACHMENT ${n}\\s*$`), s5));
const vdp3 = find(/^\s*3\.\s+RESPONSIBILITIES\.\s*$/, a[1]);
const first = (re, from) => find(re, from);
const PARTS = [
  { id: "4", title: "Requirements", text: "", root: tree("4", s4, s5, 0), reqLevel: 3 },
  { id: "CRD", title: "Attachment 1: Contractor Requirements Document (CRD)", root: tree("CRD", first(/^\s*1\.\s+GENERAL REQUIREMENTS\./, a[0]), a[1], 0), reqLevel: 2 },
  { id: "VDP", title: "Attachment 2: Vulnerability Disclosure Program Policy and Handling Procedures", root: tree("VDP", first(/^\s*1\.\s+REQUIREMENTS\.\s*$/, a[1]), vdp3, 0), reqLevel: 2 },
  { id: "NSS", title: "Attachment 3: National Security Systems (NSS)", root: tree("NSS", first(/^\s*1\.\s+REQUIREMENTS\.\s*$/, a[2]), a[3], 0), reqLevel: 2 },
  { id: "PED", title: "Attachment 4: Portable Electronic Device Security", root: tree("PED", first(/^\s*1\.\s+PORTABLE ELECTRONIC DEVICE MANAGEMENT PROCEDURES\./, a[3]), a[4], 0), reqLevel: 2 },
];
// Each attachment's own introduction (between its title and its first section) is the heading's text.
PARTS.slice(1).forEach((part, k) => {
  const start = a[k] + 1, end = lines.findIndex((l, j) => j > start && /^\s*1\.\s+[A-Z]/.test(l));
  const P = paragraphs(start, end).map((p) => join(p.lines));
  part.text = P.filter((t) => !/^[A-Z0-9 ().,–-]+$/.test(t)).join("\n");
});

// ---- Rows ----
const rows = [];
// The CSF functions are titled by name: "NIST CSF Function: Govern" → "Govern".
const titleOf = (n, text) => (n.level === 1 && /^NIST CSF Function: /.test(text) ? { title: text.replace(/^NIST CSF Function: /, ""), text: "" } : null);
for (const part of PARTS) {
  rows.push({ id: part.id, parent: "", title: part.title, text: part.text ?? "", type: "Domain" });
  if (part.root.paras.length && part.id !== "4") problems.push(`${part.id}: text before the first item: ${part.root.paras[0].slice(0, 60)}`);
  const opts = { reqLevel: part.reqLevel, rows, titleOf };
  if (part.id === "4") {
    // Section 4's introduction is the heading's text; its functions are 4.a … 4.f.
    const s = part.root.children[0];
    if (!s || s.label !== "4") { problems.push("Section 4 not found as one item"); continue; }
    rows[rows.length - 1].text = s.paras.join("\n").replace(/^REQUIREMENTS\.\s*/, "");
    for (const c of s.children) rowsFor(c, "4", (x) => `4.${x.label}`, opts);
  } else {
    for (const c of part.root.children) rowsFor(c, part.id, (x) => `${part.id} ${x.label}`, opts);
  }
}
const reqs = rows.filter((r) => r.type === "Requirement").length;
// IDs below a section: "CRD 1" + ".a" + "(1)", and "4.a" + "(1)" + "(a)".
for (const r of rows) if (!r.title && r.type === "Domain") problems.push(`${r.id}: heading without a title`);

// ---- Checks ----
const ids = new Set();
for (const r of rows) { if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`); ids.add(r.id); if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`); }
const fn = rows.filter((r) => r.parent === "4").map((r) => r.title).join(",");
if (fn !== "Govern,Identify,Protect,Detect,Respond,Recover") problems.push(`Section 4 functions: ${fn}`);
const crd = rows.filter((r) => r.parent === "CRD 1").map((r) => r.title).join(",");
if (crd !== "Govern,Identify,Protect,Detect,Respond,Recover") problems.push(`CRD functions: ${crd}`);
for (const r of rows) if (/4-30-2024|Page \d+-\d+|DOE O 205\.1D\s{2,}|Attachment \d+ – (CRD|Federal)/.test(r.text)) problems.push(`${r.id}: header text left in`);
const counts = Object.fromEntries(PARTS.map((p) => [p.id, rows.filter((r) => r.type === "Requirement" && (r.id === p.id || r.id.startsWith(p.id === "4" ? "4." : p.id + " "))).length]));
const EXPECT = { "4": 91, CRD: 24, VDP: 21, NSS: 19, PED: 3 };
for (const [k, v] of Object.entries(EXPECT)) if (counts[k] !== v) problems.push(`${k}: ${counts[k]} requirements, expected ${v}`);
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); console.log(counts); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }

const file = path.join(out, "doe-o205-1d.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${reqs} requirements (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
