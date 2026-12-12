// Rebuilds a bundled USDA Departmental Regulation (DR) or Departmental Manual (DM) profile in data/profiles from the
// Department of Agriculture's PDF of it:
//   node scripts/convert-usda-dr.mjs <DRnnnn-nnn.pdf> data/profiles [--report]
// The PDFs are USDA Office of the Chief Information Officer directives in the current format: a cover block (NUMBER,
// SUBJECT, DATE, OPI, EXPIRATION DATE), a table of contents, numbered sections in capitals (1. PURPOSE, 2. SCOPE, …
// POLICY, ROLES AND RESPONSIBILITIES, … INQUIRIES), then appendixes (acronyms, definitions, authorities). Reads them with
// poppler's pdftotext -layout through scripts/directive-text.mjs, leaving out the page numbers at the foot of each page and the closing "-END-".
//
// The profile is the directive's numbered sections as printed, numbered as the directive numbers them: each section is a
// heading titled with its capitalized name (5 Policy), its lettered paragraphs (5.a) are requirements, and so are its
// numbered items ((1), as in 6.a(1)) where a lettered paragraph has them, the lettered paragraph then being a heading
// (titled with its lead sentence when it has no title of its own, as "The USDA Chief Information Officer (CIO) will:").
// A requirement's own sub-items ((a), 1, a, i., •) stay in its text, one per line, with their markers. The cover block,
// the table of contents and the appendixes are left out.
// Checks: the directive's number and dates are read from the cover and must match DOCS; the sections run 1, 2, 3 … and
// match the table of contents; each list is numbered or lettered in order (any exception is listed in DOCS); the counts
// in DOCS. --report lists each line-end hyphen that was kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { layoutLines, tree as treeOf, rowsFor, lead, csv } from "./directive-text.mjs";

// Each directive: its cover's number, subject, date and expiration date (older ones print none), the number of requirements, and
// anything the directive prints out of the ordinary (titles: a section title its contents print otherwise; marks: footnote
// marks; table: a table's header line).
export const DOCS = {
  "DR 3505-003": { family: "usda-dr-3505-003", subject: "Access Control for Information and Information Systems", date: "August 20, 2026", expires: "August 20, 2031", requirements: 215 },
  "DM 3505-005": { family: "usda-dm-3505-005", subject: "Cybersecurity Incident Management Procedures", date: "November 30, 2018", expires: "November 30, 2023", requirements: 251 },
  "DR 3505-005": { family: "usda-dr-3505-005", subject: "Cybersecurity Incident Management", date: "November 30, 2018", expires: "November 30, 2023", requirements: 197 },
  // DR 3515-001's contents call section 3 "Special Instructions/Cancellation"; its heading reads CANCELLATIONS.
  "DR 3515-001": { family: "usda-dr-3515-001", subject: "Use of Web Measurement and Customization Technologies", date: "October 21, 2011", requirements: 47, titles: { 3: "Special Instructions/Cancellations" }, marks: ["utility.”1"], table: /^\s*Identifier\s{3,}Family\s{3,}Class\s*$/ },
  "DR 3515-002": { family: "usda-dr-3515-002", subject: "Privacy Policy and Compliance for Personally Identifiable Information (PII)", date: "October 30, 2020", expires: "October 30, 2025", requirements: 91 },
  "DR 3515-003": { family: "usda-dr-3515-003", subject: "Social Security Number Collection, Use, and Display Reduction", date: "July 8, 2026", expires: "July 8, 2031", requirements: 64 },
  "DR 3520-002": { family: "usda-dr-3520-002", subject: "Configuration Management", date: "July 17, 2019", expires: "July 17, 2024", requirements: 206 },
  "DR 3530-004": { family: "usda-dr-3530-004", subject: "Firewall Security", date: "June 9, 2026", expires: "June 9, 2031", requirements: 48 },
  "DR 3530-006": { family: "usda-dr-3530-006", subject: "Scanning and Remediation of Configuration and Patch Vulnerabilities", date: "July 6, 2026", expires: "July 6, 2031", requirements: 152 },
  "DR 3530-007": { family: "usda-dr-3530-007", subject: "Encryption Security and Public Key Infrastructure", date: "August 5, 2024", expires: "August 5, 2029", requirements: 101 },
  "DR 3530-008": { family: "usda-dr-3530-008", subject: "Mainframe Security", date: "May 11, 2026", expires: "May 11, 2031", requirements: 54 },
  "DR 3540-004": { family: "usda-dr-3540-004", subject: "Information and Communication Technology (ICT) Supply Chain Risk Management (SCRM)", date: "May 30, 2023", expires: "May 30, 2028", requirements: 71 },
  "DR 3540-005": { family: "usda-dr-3540-005", subject: "Cybersecurity Risk Management Framework", date: "June 23, 2026", expires: "June 23, 2031", requirements: 163 },
  "DR 3545-001": { family: "usda-dr-3545-001", subject: "Information Security Awareness (ISA) Program", date: "September 18, 2026", expires: "September 18, 2031", requirements: 65 },
  "DR 3545-003": { family: "usda-dr-3545-003", subject: "Suitability Requirements Permitting Personnel Access to Information Systems", date: "September 16, 2021", expires: "September 16, 2026", requirements: 124 },
  "DR 3571-001": { family: "usda-dr-3571-001", subject: "Information System Contingency and Disaster Recovery Planning", date: "October 28, 2026", expires: "October 28, 2031", requirements: 145 },
  "DR 3575-002": { family: "usda-dr-3575-002", subject: "System and Information Integrity", date: "June 9, 2026", expires: "June 9, 2031", requirements: 106 },
  "DR 3575-003": { family: "usda-dr-3575-003", subject: "Information Systems Log Retention Requirements", date: "July 7, 2022", expires: "July 7, 2027", requirements: 74 },
  "DR 3575-004": { family: "usda-dr-3575-004", subject: "Information Technology Security Baselines and Security Control Tailoring", date: "November 21, 2023", expires: "November 21, 2028", requirements: 193 },
  "DR 3580-004": { family: "usda-dr-3580-004", subject: "Securing Remote Access to USDA Information Systems and Client Devices", date: "November 30, 2018", expires: "November 30, 2023", requirements: 196 },
  "DR 3580-005": { family: "usda-dr-3580-005", subject: "Securing Client Devices for International Travel", date: "November 30, 2018", expires: "November 30, 2023", requirements: 113 },
};

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-usda-dr.mjs <DRnnnn-nnn.pdf> <output folder> [--report]"); process.exit(1); }
const problems = [], hyphens = [];
const { raw, lines: all, footnotes } = layoutLines(pdf, () => false);
// Page numbers alone at the foot of a page.
// ---- Cover ----
const cover = raw.split("\f")[0];
const num = /\b(D[RM] \d{4}-\d{3})\b/.exec(cover)?.[1];
const doc = DOCS[num];
if (!/U\.S\. DEPARTMENT OF AGRICULTURE/.test(cover) || !doc) { console.error(`This isn't one of the USDA directives this converter knows (${Object.keys(DOCS).join(", ")}).`); process.exit(1); }
// The cover is two columns (the subject and OPI on the left, the number and dates on the right), which pdftotext
// interleaves; with the labels, the number and the dates taken out, the rest must hold the subject, and its dates
// must be the date and then the expiration date (older directives have none).
const head = cover.slice(0, cover.search(/^\s*Section\s+Page\s*$/m) >>> 0);
const dates = head.match(/[A-Z][a-z]+ \d{1,2}, \d{4}/g) ?? [];
if (dates.join("|") !== [doc.date, doc.expires].filter(Boolean).join("|")) problems.push(`Cover dates ${dates.join(", ")}, expected ${doc.date}, ${doc.expires ?? "none"}`);
const words = head.replace(/[A-Z][a-z]+ \d{1,2}, \d{4}|EXPIRATION DATE:|DATE:|NUMBER:|Number:|SUBJECT:|OPI:|D[RM] \d{4}-\d{3}/g, " ").replace(/\s+/g, " ");
if (!words.includes(doc.subject)) problems.push(`Cover subject isn't "${doc.subject}": ${words.slice(0, 200)}`);

const kept0 = all.filter((l) => !/^\s{20,}\d{1,2}$/.test(l) && !/^\s*-END-\s*$/.test(l));
// A footnote at the foot of a page: its number alone at the margin after a blank line, then its text, up to the page
// break. Its mark in the text (listed in DOCS as the word it ends, "utility.”1") is taken out.
const notes = [];
const kept = [];
for (let i = 0; i < kept0.length; i++) {
  if (/^\d{1,2}$/.test(kept0[i]) && !kept0[i - 1]?.trim()) {
    const n = kept0[i];
    let t = [];
    for (i++; i < kept0.length && kept0[i] !== "\f"; i++) t.push(kept0[i].trim());
    notes.push({ n, text: t.filter(Boolean).join(" ") });
    i--; continue;
  }
  kept.push(kept0[i]);
}
const marks = doc.marks ?? [];
if (notes.map((x) => x.n).join() !== marks.map((_, k) => k + 1).join()) problems.push(`Footnotes ${notes.map((x) => x.n).join(",") || "none"}, expected ${marks.length}`);
for (const m of marks) {
  const at = kept.flatMap((l, i) => (l.includes(m) ? [i] : []));
  if (at.length !== 1) problems.push(`Footnote mark "${m}" found ${at.length} times`);
  else kept[at[0]] = kept[at[0]].replace(m, m.replace(/\d+$/, ""));
}
// A marker line set further left than the line before it starts a new paragraph even with no blank line between them
// (DR 3580-005's "USDA." / "b. This directive builds on …").
const indent = (l) => l.length - l.trimStart().length;
const spaced = kept.flatMap((l, i) => (i && kept[i - 1].trim() && /^\s*(\d{1,2}\.|[a-z]\.|\(\d{1,2}\)|\([a-z]\))\s/.test(l) && indent(l) < indent(kept[i - 1]) ? ["", l] : [l]));
// A table (DR 3515-001's NIST controls under 1.c): its header names the columns, and each row becomes a line of its own
// in the paragraph's text, each cell labeled with its column ("Identifier: AC-8; Family: Access Control; Class:
// Technical"), up to the blank line after it.
const lines = [];
for (let i = 0; i < spaced.length; i++) {
  if (!doc.table || !doc.table.test(spaced[i])) { lines.push(spaced[i]); continue; }
  const cols = spaced[i].trim().split(/\s{3,}/);
  for (i++; i < spaced.length && spaced[i].trim(); i++) {
    const cells = spaced[i].trim().split(/\s{3,}/);
    if (cells.length !== cols.length) problems.push(`Table row "${spaced[i].trim()}" doesn't have ${cols.length} cells`);
    lines.push("", "    " + cells.map((c, k) => `${cols[k]}: ${c}`).join("; "));
  }
  lines.push(spaced[i] ?? "");
}

// ---- Table of contents and body ----
const toc = [...cover.matchAll(/^\s*(\d{1,2})\.?\s+([A-Z][^\n]*?)\s{2,}\d{1,2}\s*$/gm)].map((m) => ({ n: Number(m[1]), title: m[2].trim() }));
const start = lines.findIndex((l) => /^\s*1\.\s+PURPOSE\s*$/.test(l));
const end = lines.findIndex((l, i) => i > start && /^\s*APPENDIX [A-Z]\s*$/.test(l));
if (start < 0 || end < 0) { console.error("Couldn't find the body (1. PURPOSE … APPENDIX A)."); process.exit(1); }
const exempt = (m) => (doc.exempt ?? []).includes(m.label);
const root = treeOf(lines, { name: num, from: start, to: end, firstLevel: 0, problems, hyphens, exempt });
if (root.paras.length) problems.push(`Text before section 1: ${root.paras[0].slice(0, 60)}`);
const secs = root.children;
if (secs.map((s) => s.ord).join() !== secs.map((_, i) => i + 1).join()) problems.push(`Sections ${secs.map((s) => s.label).join(",")}`);
if (toc.length && secs.length !== toc.length) problems.push(`${secs.length} sections, ${toc.length} in the contents`);

// ---- Rows ----
const rows = [];
// A section is titled as in the table of contents ("Special Instructions/Cancellations"), checked against its heading in
// capitals in the body; any text right under the heading is the section's.
const norm = (t) => t.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
// Below a section, a title-case lead up to a full stop is the title ("Incident Command."), unless it ends in an
// abbreviation ("44 U.S.C.") or is a citation ("NIST, SP 800-39, …"); a short paragraph with no full stop is a title
// only for a heading (an item with items under it).
const titleOf = (n, text) => {
  if (n.level !== 0) {
    const [first, ...more] = text.split("\n");
    const l = lead(first);
    if (!l.title) return { title: "", text };
    if (/\b([A-Z]\.)*[A-Z]$/.test(l.title) || (/,/.test(l.title) && /\d/.test(l.title))) return { title: "", text };
    if (!l.text && !more.length && !n.children.length) return { title: "", text };
    return { title: l.title, text: [l.text, ...more].filter(Boolean).join("\n") };
  }
  const [head, ...rest] = text.split("\n");
  const t = doc.titles?.[n.ord] ? { title: doc.titles[n.ord] } : toc[n.ord - 1];
  if (!t || norm(head) !== norm(t.title)) { problems.push(`Section ${n.label} "${head}" isn't the contents' "${t?.title}"`); return null; }
  return { title: t.title, text: rest.join("\n") };
};
for (const s of secs) rowsFor(s, "", (x) => x.label, { reqLevel: 2, rows, titleOf });
// A lettered paragraph with numbered items and a long lead is a heading holding that lead as its text, untitled.
for (const r of rows) if (r.type === "Domain" && !r.title && !r.text) problems.push(`${r.id}: empty heading`);
for (const r of rows) if (r.type === "Requirement" && !r.text && !r.title) problems.push(`${r.id}: empty requirement`);
const ids = new Set();
for (const r of rows) { if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`); ids.add(r.id); }
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (reqs !== doc.requirements) problems.push(`${reqs} requirements, expected ${doc.requirements}`);
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, `${doc.family}.csv`);
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${reqs} requirements.`);
