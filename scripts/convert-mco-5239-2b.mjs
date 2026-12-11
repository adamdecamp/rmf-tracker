// Rebuilds the bundled MCO 5239.2B profile in data/profiles from the Marine Corps' PDF of the order (Marine Corps
// Publications Electronic Library, https://www.marines.mil/News/Publications/MCPEL/):
//   node scripts/convert-mco-5239-2b.mjs <MCO 5239.2B.pdf> data/profiles [--report]
// The PDF is Marine Corps Order 5239.2B, "Marine Corps Cybersecurity," 05 NOV 2015 (C4), DISTRIBUTION STATEMENT A.
// Reads it with poppler's pdftotext -layout (poppler-utils), leaving out the running header at the top of each page
// ("MCO 5239.2B" / "05 NOV 2015") and the page number at its foot ("6", "A-1   Enclosure (3)").
//
// The profile, numbered as the order numbers it:
//   1 … 6   The order's paragraphs (1. Situation … 6. Command and Signal): 4.a.(3).(a).1 …
//   A       Enclosure (3), Appendix A, Marine Corps Command Cyber Readiness Inspection (CCRI) Preparation Processes and
//           Requirements: A.2.(1) …
// A paragraph with items under it is a heading; so is an item whose first paragraph is only a title-case lead
// ("a. Commander's Intent and Concept of Operations"), titled with it, or a short one ending in a colon ("(a) Director,
// Command, Control, Communications, and Computers (C4)/… shall:"), titled with its sentence. Other items are
// requirements, their own sub-items in their text, one per line, with the order's markers (a., (1), (a), 1., a.). The
// references, the signature block, the distribution line, and Enclosures (1) Definitions and (2) Acronyms are left out.
// Checks: each list is numbered or lettered in order, every page has the header and page number, the top-level rows,
// and the counts below. --report lists the line-end hyphens that were kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { paragraphs as paras, join as joinWith, lead, csv, PAGE } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-mco-5239-2b.mjs <MCO 5239.2B.pdf> <output folder> [--report]"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
if (!/MARINE CORPS ORDER 5239\.2B/.test(raw) || !/Subj:\s+MARINE CORPS CYBERSECURITY/.test(raw) || !/05 NOV 2015/.test(raw)) { console.error("This doesn't look like MCO 5239.2B (05 NOV 2015)."); process.exit(1); }

const problems = [], hyphens = [];
const FOOTER = /^\s*([0-9]+|[0-9A]-[0-9]+\s+Enclosure \(\d\))\s*$/;
const lines = [];
raw.split("\f").forEach((page, p) => {
  const L = page.split("\n").map((l) => l.replace(/\s+$/, ""));
  while (L.length && !L.at(-1)) L.pop();
  if (!L.length) return;
  if (p > 0) {
    const a = L.findIndex((l) => l), b = L.findIndex((l, k) => k > a && l);
    if (/^\s+MCO 5239\.2B$/.test(L[a]) && /^\s+05 NOV 2015$/.test(L[b])) L.splice(0, b + 1); else problems.push(`page ${p + 1}: no running header`);
    while (L.length && !L[0]) L.shift();
  }
  if (FOOTER.test(L.at(-1))) L.pop(); else if (p > 0) problems.push(`page ${p + 1}: no page number`);
  while (lines.length && !lines.at(-1)) lines.pop();
  if (p > 0) lines.push(PAGE);
  lines.push(...L);
});

// An indented item marker starts an item even without a blank line before it ("5. Develop and maintain …" straight
// after item 4's last line): continuation lines run from the margin.
for (let i = lines.length - 1; i > 0; i--) {
  if (/^\s{4,}(\d+\.|[a-z]\.|\(\d+\)|\([a-z]\))\s+\S/.test(lines[i]) && lines[i - 1] && lines[i - 1] !== PAGE) lines.splice(i, 0, "");
}

// ---- Parts ----
const find = (re, from = 0) => { const i = lines.findIndex((l, j) => j >= from && re.test(l)); if (i < 0) problems.push(`Couldn't find ${re}`); return i; };
const body = find(/^1\.\s+Situation$/);
const signed = find(/^\s+D\. A\. CRALL$/, body);
const app = find(/^\s+APPPENDIX A$/, signed);
const appStart = find(/^A\.1\. /, app);
const PARTS = [
  { id: "", from: body, to: signed, appendix: false },
  { id: "A", title: "Appendix A: Marine Corps Command Cyber Readiness Inspection (CCRI) Preparation Processes and Requirements", from: appStart, to: lines.length, appendix: true },
];

// ---- Items ----
// Levels: 0 "1." at the margin (in Appendix A, "A.1."), 1 "a.", 2 "(1)", 3 "(a)", 4 "1." (indented), 5 "a." (under a
// level-4 item, indented further than the order's own letters).
function markerOf(t, indent, stack, appendix) {
  let m;
  if (appendix && (m = /^A\.(\d+)\.\s+(?=\S)/.exec(t))) return { level: 0, label: `A.${m[1]}`, ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^(\d+)\.\s+(?=\S)/.exec(t))) {
    if (indent <= 2) return appendix ? null : { level: 0, label: m[1], ord: Number(m[1]), rest: t.slice(m[0].length) };
    return { level: 4, label: m[1], ord: Number(m[1]), rest: t.slice(m[0].length) };
  }
  if ((m = /^([a-z])\.\s+(?=\S)/.exec(t))) return { level: stack.some((s) => s.level === 4) && indent > 12 ? 5 : 1, label: m[1], ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  if ((m = /^\((\d+)\)\s+(?=\S)/.exec(t))) return { level: 2, label: `(${m[1]})`, ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^\(([a-z])\)\s+(?=\S)/.exec(t))) return { level: 3, label: `(${m[1]})`, ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  return null;
}
function treeOf(name, from, to, appendix) {
  const root = { level: -1, label: "", children: [], paras: [] };
  const stack = [root];
  for (const p of paras(lines, from, to)) {
    const t = joinWith(p.lines, hyphens).replace(/\s{2,}/g, " ");
    const depth = stack.at(-1).level;
    const m = markerOf(t, p.indent, stack, appendix);
    const fits = m && (stack.slice(1).some((s) => s.level === m.level) || m.level === depth + 1 || (m.level > depth && m.ord === 1));
    if (!fits) { stack.at(-1).paras.push(t); continue; }
    while (stack.at(-1).level >= m.level) stack.pop();
    const parent = stack.at(-1), prev = parent.children.at(-1), want = prev ? prev.ord + 1 : 1;
    if (m.ord !== want) problems.push(`${name} line ${p.line}: ${m.label} where ${want} was expected`);
    const item = { level: m.level, label: m.label, ord: m.ord, paras: [m.rest], children: [] };
    parent.children.push(item);
    stack.push(item);
  }
  return root;
}

// ---- Rows ----
const rows = [];
const flat = (n) => n.children.flatMap((c) => [`${c.label}${/^\d+$|^[a-z]$/.test(c.label) ? "." : ""} ${c.paras.join("\n")}`, ...flat(c)]);
function emit(n, parent, id) {
  const l = lead(n.paras[0]);
  let { title } = l, text = [l.text, ...n.paras.slice(1)].filter(Boolean).join("\n");
  if (n.children.length) {
    if (n.level === 0 || (title && !l.text)) {
      rows.push({ id, parent, title, text, type: "Domain" });
    } else if (!title && n.paras.length === 1 && /:$/.test(n.paras[0]) && n.paras[0].length <= 200) {
      rows.push({ id, parent, title: n.paras[0].replace(/:$/, ""), text: "", type: "Domain" });
    } else {
      rows.push({ id, parent, title, text: [text, ...flat(n)].filter(Boolean).join("\n"), type: "Requirement" });
      return;
    }
    if (!rows.at(-1).title) problems.push(`${id}: heading without a title`);
    for (const c of n.children) emit(c, id, `${id}.${c.label}`);
    return;
  }
  rows.push({ id, parent, title, text, type: "Requirement" });
}
for (const part of PARTS) {
  const root = treeOf(part.id || "Order", part.from, part.to, part.appendix);
  if (root.paras.length) problems.push(`${part.id || "Order"}: text before the first paragraph: ${root.paras[0].slice(0, 60)}`);
  if (part.id) rows.push({ id: part.id, parent: "", title: part.title, text: "", type: "Domain" });
  for (const c of root.children) emit(c, part.id, c.label);
}

// ---- Checks ----
const ids = new Set();
for (const r of rows) {
  if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`);
  if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`);
  if (r.text.split("\n").some((l) => /^(MCO 5239\.2B|05 NOV 2015)$|Enclosure \(\d\)$/.test(l))) problems.push(`${r.id}: header or footer text left in`);
  ids.add(r.id);
}
const top = rows.filter((r) => !r.parent).map((r) => r.id).join(",");
if (top !== "1,2,3,4,5,6,A") problems.push(`Top-level rows: ${top}`);
const counts = { Order: rows.filter((r) => r.type === "Requirement" && !r.id.startsWith("A")).length, A: rows.filter((r) => r.type === "Requirement" && r.id.startsWith("A")).length };
const EXPECT = { Order: 185, A: 31 };
for (const [k, v] of Object.entries(EXPECT)) if (counts[k] !== v) problems.push(`${k}: ${counts[k]} requirements, expected ${v}`);
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); console.log(counts); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "mco-5239-2b.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${rows.filter((r) => r.type === "Requirement").length} requirements (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
