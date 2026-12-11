// Rebuilds the bundled DoDI 8500.01 profile in data/profiles from the PDF on the DoD Issuances Website
// (https://www.esd.whs.mil/DD/):
//   node scripts/convert-dodi-8500-01.mjs <850001p.pdf> data/profiles [--report]
// The PDF is DoD Instruction 8500.01, "Cybersecurity," March 14, 2014, Incorporating Change 1, Effective October 7,
// 2019 (DoD CIO). It is in the DoD issuances' older format (numbered paragraphs, then enclosures), unlike the ones
// scripts/convert-dod-issuance.mjs reads. Reads the PDF with poppler's pdftotext -layout (poppler-utils), leaving out
// the running header at the top of each page ("DoDI 8500.01, March 14, 2014"; page 6 prints "DoDI 8500.02") and the
// footer at its foot ("Change 1, 10/07/2019   14   ENCLOSURE 2").
//
// The profile, numbered as the instruction numbers it:
//   1 … 8   The instruction's own paragraphs (1. PURPOSE … 8. EFFECTIVE DATE): 3.a.(1) …
//   E2      Enclosure 2, Responsibilities: E2.1.a …
//   E3      Enclosure 3, Procedures: E3.2.a.(1) …
// A numbered paragraph with items under it is a heading, titled as printed (DoD CIO, RISK MANAGEMENT); its items are
// its requirements, and an item whose first paragraph is only a title-case lead ("a. Risk Management"), or a titled
// item whose items are all titled ("a. IT." over "(1) Information Systems." …), is a heading too. A requirement's own sub-items stay in its text, one per line, with the
// instruction's markers (a., (1), (a), 1., a.). Figures 1 and 2 are diagrams: their captions alone are kept, in the text
// of the item each follows. Enclosure 1 (References), the table of contents and the glossary are left out.
// Checks: each list is numbered or lettered in order, every page has the header and footer, and the counts below.
// --report lists the line-end hyphens that were kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { paragraphs as paras, join as joinWith, lead, csv, PAGE } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-dodi-8500-01.mjs <850001p.pdf> <output folder> [--report]"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
const cover = raw.slice(0, raw.indexOf("\f"));
if (!/NUMBER 8500\.01/.test(cover) || !/March 14, 2014/.test(cover) || !/Incorporating Change 1, Effective October 7, 2019/.test(cover) || !/SUBJECT:\s+Cybersecurity/.test(cover)) { console.error("This doesn't look like DoDI 8500.01 with Change 1 (October 7, 2019)."); process.exit(1); }

const problems = [], hyphens = [];
const HEADER = /^\s*DoDI 850[01]\.0[12], March 14, 2014\s*$/;
const FOOTER = /^\s*Change 1, 10\/07\/2019\s+\d+(\s+(ENCLOSURE \d|CONTENTS|GLOSSARY))?\s*$/;
const lines = [];
raw.split("\f").forEach((page, p) => {
  const L = page.split("\n").map((l) => l.replace(/\s+$/, ""));
  while (L.length && !L.at(-1)) L.pop();
  if (!L.length) return;
  if (p > 0) {
    const top = L.findIndex((l) => l);
    if (HEADER.test(L[top])) L.splice(0, top + 1); else problems.push(`page ${p + 1}: no running header`);
    while (L.length && !L[0]) L.shift();
  }
  if (FOOTER.test(L.at(-1))) L.pop(); else if (p > 0) problems.push(`page ${p + 1}: no footer`);
  while (lines.length && !lines.at(-1)) lines.pop();
  if (p > 0) lines.push(PAGE);
  lines.push(...L);
});

// ---- Parts ----
const find = (re, from = 0) => { const i = lines.findIndex((l, j) => j >= from && re.test(l)); if (i < 0) problems.push(`Couldn't find ${re}`); return i; };
const body = find(/^1\. PURPOSE\. This instruction:$/);
const signed = find(/^\s+Teresa M\. Takai$/, body);
const toc = find(/^\s+TABLE OF CONTENTS$/, signed);
const e2 = find(/^\s+ENCLOSURE 2$/, toc + 40), e3 = find(/^\s+ENCLOSURE 3$/, e2), gl = find(/^\s+GLOSSARY$/, e3);
// Each enclosure's title line ("RESPONSIBILITIES") follows its "ENCLOSURE n" line.
const after = (i, title) => { const j = lines.findIndex((l, k) => k > i && l.trim()); if (lines[j]?.trim() !== title) problems.push(`Enclosure title ${title} not found`); return j + 1; };
const PARTS = [
  { id: "", from: body, to: signed },
  { id: "E2", title: "Enclosure 2: Responsibilities", from: after(e2, "RESPONSIBILITIES"), to: e3 },
  { id: "E3", title: "Enclosure 3: Procedures", from: after(e3, "PROCEDURES"), to: gl },
];

// ---- Figures ----
// A caption and the diagram after it, up to the next item, is cut out; the caption is kept as a line of the item before.
const figures = [];
for (let i = body; i < gl; i++) {
  const c = /^\s{10,}(Figure (\d+)\. \S.*)$/.exec(lines[i]);
  if (!c) continue;
  let j = i + 1;
  while (j < gl && !(lines[j] !== PAGE && lines[j].trim() && /^\s*(\(\d+\)|[a-z]\.|\d+\.)\s/.test(lines[j]))) j++;
  figures.push(c[1].trim());
  lines.splice(i, j - i, "", `\u0000FIGURE${figures.length - 1}`, ...Array(Math.max(0, j - i - 3)).fill(""), "");
  i = j - 1;
}
if (figures.join("|") !== "Figure 1. Three-Tiered Approach to Risk Management|Figure 2. DoD Information Technology") problems.push(`Figures: ${figures.join("|")}`);

// A line-end hyphen is kept and the lines joined ("non-" / "DoD"), but before "and" or "or" ("IA-" / "and IA-enabled")
// the space is kept too.
function join(ls) {
  const parts = [ls[0]];
  for (const l of ls.slice(1)) {
    if (/\S-$/.test(parts.at(-1)) && /^(and|or)\s/.test(l)) parts.push(" " + l);
    else parts.push(joinWith([parts.pop(), l], hyphens).slice(0));
  }
  return parts.join("");
}

// ---- Items ----
// Levels: 0 "1." (at the margin), 1 "a.", 2 "(1)", 3 "(a)", 4 "1." (indented), 5 "a." (under a level-4 item, indented).
function markerOf(t, indent, stack) {
  let m;
  if ((m = /^(\d+)\.\s+(?=\S)/.exec(t))) return { level: indent <= 2 ? 0 : 4, label: m[1], ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^([a-z])\.\s+(?=\S)/.exec(t))) return { level: stack.some((s) => s.level === 4) && indent > 12 ? 5 : 1, label: m[1], ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  if ((m = /^\((\d+)\)\s+(?=\S)/.exec(t))) return { level: 2, label: `(${m[1]})`, ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^\(([a-z])\)\s+(?=\S)/.exec(t))) return { level: 3, label: `(${m[1]})`, ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  return null;
}
function treeOf(name, from, to) {
  const root = { level: -1, label: "", children: [], paras: [] };
  const stack = [root];
  for (const p of paras(lines, from, to)) {
    const t = join(p.lines);
    const f = /^\u0000FIGURE(\d+)$/.exec(t);
    if (f) { stack.at(-1).paras.push(figures[Number(f[1])]); continue; }
    const depth = stack.at(-1).level;
    const m = markerOf(t, p.indent, stack);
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
  let title, text;
  if (n.level === 0) {
    // "1. DoD CIO. The DoD CIO:", "2. RISK MANAGEMENT", "3. POLICY. It is DoD policy that:": the capitalized lead is the title.
    // The title runs to the first full stop outside parentheses ("PRIVILEGED USERS (E.G. SYSTEM ADMINISTRATOR)"); its words
    // start with a capital, but "of" ("ISOs of DoD IT").
    let m = null;
    for (let k = 0, depth = 0; k < n.paras[0].length && !m; k++) {
      const ch = n.paras[0][k];
      if (ch === "(") depth++; else if (ch === ")") depth--;
      else if (ch === "." && !depth && (k === n.paras[0].length - 1 || n.paras[0][k + 1] === " ")) m = [null, n.paras[0].slice(0, k), n.paras[0].slice(k + 1).trim()];
    }
    if (!m && n.paras[0].length < 80) m = [null, n.paras[0], ""];
    if (!m || !m[1].split(/\s+/).every((w) => w === "of" || !/^[a-z]/.test(w))) { problems.push(`${id}: no capitalized title: ${n.paras[0].slice(0, 60)}`); return; }
    title = m[1]; text = [m[2] ?? "", ...n.paras.slice(1)].filter(Boolean).join("\n");
    if (n.children.length) {
      rows.push({ id, parent, title, text, type: "Domain" });
      for (const c of n.children) emit(c, id, `${id}.${c.label}`);
      return;
    }
  } else {
    const l = lead(n.paras[0]);
    title = l.title; text = [l.text, ...n.paras.slice(1)].filter(Boolean).join("\n");
    // A titled item whose items are all titled ("a. IT. Cybersecurity applies …" / "(1) Information Systems. …") is a
    // heading too; its own text is the heading's.
    if (n.children.length && title && (!l.text || n.children.every((c) => lead(c.paras[0]).title))) {
      rows.push({ id, parent, title, text, type: "Domain" });
      for (const c of n.children) emit(c, id, `${id}.${c.label}`);
      return;
    }
  }
  rows.push({ id, parent, title, text: [text, ...flat(n)].filter(Boolean).join("\n"), type: "Requirement" });
}
for (const part of PARTS) {
  const root = treeOf(part.id || "Instruction", part.from, part.to);
  if (root.paras.length) problems.push(`${part.id || "Instruction"}: text before the first paragraph: ${root.paras[0].slice(0, 60)}`);
  if (part.id) rows.push({ id: part.id, parent: "", title: part.title, text: "", type: "Domain" });
  for (const c of root.children) emit(c, part.id, part.id ? `${part.id}.${c.label}` : c.label);
}

// ---- Checks ----
const ids = new Set();
for (const r of rows) {
  if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`);
  if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`);
  if (!r.title && r.type === "Domain") problems.push(`${r.id}: heading without a title`);
  if (r.text.split("\n").some((l) => HEADER.test(l) || FOOTER.test(l))) problems.push(`${r.id}: header or footer text left in`);
  ids.add(r.id);
}
const top = rows.filter((r) => !r.parent).map((r) => r.id).join(",");
if (top !== "1,2,3,4,5,6,7,8,E2,E3") problems.push(`Top-level rows: ${top}`);
const count = (p) => rows.filter((r) => r.type === "Requirement" && (p ? r.id.startsWith(p + ".") : !/^E/.test(r.id))).length;
const counts = { Instruction: count(""), E2: count("E2"), E3: count("E3") };
const EXPECT = { Instruction: 40, E2: 117, E3: 145 };
for (const [k, v] of Object.entries(EXPECT)) if (counts[k] !== v) problems.push(`${k}: ${counts[k]} requirements, expected ${v}`);
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); console.log(counts); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "dodi-8500-01.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${rows.filter((r) => r.type === "Requirement").length} requirements (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
