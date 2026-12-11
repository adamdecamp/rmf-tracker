// Rebuilds the bundled SECNAV 5239 profile in data/profiles from the Department of the Navy Issuances PDFs
// (https://www.secnav.navy.mil/doni/):
//   node scripts/convert-secnav-5239.mjs <SECNAVINST 5239.3C.pdf> <SECNAV M-5239.3.pdf> data/profiles [--report]
// The PDFs are SECNAVINST 5239.3C, "Department of the Navy Cybersecurity Policy," 2 May 16 (a scan with an OCR text
// layer; distribution: electronic only, via the DON Issuances website), and SECNAV M-5239.3, "Department of the Navy
// Cybersecurity Manual," 22 Apr 2022. Reads them with poppler's pdftotext -layout (poppler-utils), leaving out the
// running header at the top of each page ("SECNAVINST 5239.3C" / "2 May 16", "SECNAV M-5239.3" / "22 Apr 2022") and the
// page number at its foot ("2   Enclosure (2)", "2-1").
//
// The profile has one heading per issuance, and each issuance's IDs start with its number:
//   5239.3C        The instruction's paragraphs (1. Purpose … 8. Reports): 5239.3C 5.d.(1) …, and Enclosure (2),
//                  Responsibilities: 5239.3C E2.1.a …
//   M-5239.3       The manual's chapters (CHAPTER 1: INTRODUCTION …): M-5239.3 2.3.a …, a chapter's paragraph numbers
//                  following its number (2.3 is paragraph 3 of Chapter 2). Its paragraphs are titled as its table of
//                  contents titles them.
// A paragraph with items under it is a heading; so is an item whose first paragraph is only a title-case lead, titled
// with it, or a short one ending in a colon ("1. The DON CIO shall:"), titled with its sentence. Other items are
// requirements, their own sub-items in their text, one per line, with the issuance's markers (a., (1), (a), 1., a.).
// Left out: the instruction's letterhead, signature, distribution and Enclosure (1) References; the manual's cover,
// table of issuances, foreword, table of contents and Appendices A to C (references, definitions, acronyms).
//
// 5239.3C's OCR text has words split by stray spaces and one wrong letter, all on its first page; OCR_FIXES lists each
// correction, checked against the scanned page (the only letter fix, "N~val" → "Naval", was approved by the user).
// Checks: each list is numbered or lettered in order, every page has the header and page number, each OCR fix is
// applied exactly once, the manual's chapters and paragraphs match its table of contents, and the counts below.
// --report lists the line-end hyphens that were kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { paragraphs as paras, join as joinWith, lead, sectionTitle, csv, PAGE } from "./directive-text.mjs";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const report = process.argv.includes("--report");
const [instPdf, manPdf, out] = args;
if (!instPdf || !manPdf || !out) { console.error("Usage: node scripts/convert-secnav-5239.mjs <SECNAVINST 5239.3C.pdf> <SECNAV M-5239.3.pdf> <output folder> [--report]"); process.exit(1); }

// [OCR text, correction]: on 5239.3C's first page.
const OCR_FIXES = [
  ["a . Establishes", "a. Establishes"],
  ["the off icial responsible", "the official responsible"],
  ["compliance wi th", "compliance with"],
  ["for dev eloping,", "for developing,"],
  ["SECNAVINST 5239 . 3B", "SECNAVINST 5239.3B"],
  ["(a),     (c), and (d) .", "(a), (c), and (d)."],
  ["Chief of N~val", "Chief of Naval"],
  ["Corps (CMC) , and", "Corps (CMC), and"],
  ["and U . S. Marine", "and U.S. Marine"],
  ["organiz ations.", "organizations."],
  ["apply to al l DON", "apply to all DON"],
  ["of the DON .", "of the DON."],
  ["Reports.The reporting", "Reports. The reporting"],
];

const problems = [], hyphens = [], rows = [];

function readLines(pdf, { header, footer, name }) {
  const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
  const lines = [];
  raw.split("\f").forEach((page, p) => {
    const L = page.split("\n").map((l) => l.replace(/\s+$/, ""));
    while (L.length && !L.at(-1)) L.pop();
    if (!L.length) return;
    if (p > 0) {
      const a = L.findIndex((l) => l), b = L.findIndex((l, k) => k > a && l);
      if (header[0].test(L[a]) && header[1].test(L[b])) L.splice(0, b + 1); else problems.push(`${name} page ${p + 1}: no running header`);
      while (L.length && !L[0]) L.shift();
    }
    if (footer.test(L.at(-1))) L.pop(); else if (p > 0) problems.push(`${name} page ${p + 1}: no page number`);
    while (lines.length && !lines.at(-1)) lines.pop();
    if (p > 0) lines.push(PAGE);
    lines.push(...L);
  });
  // An indented item marker starts an item even without a blank line before it.
  for (let i = lines.length - 1; i > 0; i--) if (/^\s{4,}(\d+\.|[a-z]\.|\(\d+\)|\([a-z]\))\s+\S/.test(lines[i]) && lines[i - 1] && lines[i - 1] !== PAGE) lines.splice(i, 0, "");
  return { raw, lines };
}

// ---- Items ----
// Levels: 0 "1." at the margin, 1 "a.", 2 "(1)", 3 "(a)", 4 "1." (indented), 5 "a." (under a level-4 item, indented).
function markerOf(t, indent, stack) {
  let m;
  if ((m = /^(\d+)\.\s+(?=\S)/.exec(t))) return { level: indent <= 2 ? 0 : 4, label: m[1], ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^([a-z])\.\s+(?=\S)/.exec(t))) return { level: stack.some((s) => s.level === 4) && indent > 12 ? 5 : 1, label: m[1], ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  if ((m = /^\((\d+)\)\s+(?=\S)/.exec(t))) return { level: 2, label: `(${m[1]})`, ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^\(([a-z])\)\s+(?=\S)/.exec(t))) return { level: 3, label: `(${m[1]})`, ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  return null;
}
function treeOf(lines, name, from, to) {
  const root = { level: -1, label: "", children: [], paras: [] };
  const stack = [root];
  for (const p of paras(lines, from, to)) {
    const t = joinWith(p.lines, hyphens).replace(/\s{2,}/g, " ");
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
  if (root.paras.length) problems.push(`${name}: text before the first paragraph: ${root.paras[0].slice(0, 60)}`);
  return root;
}

// ---- Rows ----
const flat = (n) => n.children.flatMap((c) => [`${c.label}${/^\d+$|^[a-z]$/.test(c.label) ? "." : ""} ${c.paras.join("\n")}`, ...flat(c)]);
// own: the title and text of a paragraph whose title comes from elsewhere (the manual's table of contents).
function emit(n, parent, id, own) {
  const l = own ?? lead(n.paras[0]);
  let { title } = l;
  const text = [l.text, ...n.paras.slice(1)].filter(Boolean).join("\n");
  if (n.children.length) {
    if (n.level === 0 && title) rows.push({ id, parent, title, text, type: "Domain" });
    else if (title && !l.text) rows.push({ id, parent, title, text, type: "Domain" });
    else if (!title && n.paras.length === 1 && /:$/.test(n.paras[0]) && n.paras[0].length <= 200) rows.push({ id, parent, title: n.paras[0].replace(/:$/, ""), text: "", type: "Domain" });
    else { rows.push({ id, parent, title, text: [text, ...flat(n)].filter(Boolean).join("\n"), type: "Requirement" }); return; }
    for (const c of n.children) emit(c, id, `${id}.${c.label}`);
    return;
  }
  rows.push({ id, parent, title, text, type: "Requirement" });
}
const find = (lines, re, from = 0) => { const i = lines.findIndex((l, j) => j >= from && re.test(l)); if (i < 0) problems.push(`Couldn't find ${re}`); return i; };

// ---- SECNAVINST 5239.3C ----
{
  const { raw, lines } = readLines(instPdf, { name: "5239.3C", header: [/^\s+SECNAVINST 5239\.3C$/, /^\s+2 May 16$/], footer: /^\s*(\d+\s+)?(\d+|Enclosure \(\d\))$/ });
  if (!/SECNAV I ?NSTRUCTION 5239\.3C/.test(raw) || !/DEPARTMENT OF THE NAVY CYBERSECURITY POLICY/.test(raw)) { console.error(`${instPdf} doesn't look like SECNAVINST 5239.3C.`); process.exit(1); }
  for (const [a, b] of OCR_FIXES) {
    const at = lines.map((l, i) => (l.includes(a) ? i : -1)).filter((i) => i >= 0);
    if (at.length !== 1 || lines[at[0]].split(a).length !== 2) { problems.push(`OCR fix "${a}" found ${at.length} times`); continue; }
    lines[at[0]] = lines[at[0]].replace(a, b);
  }
  const body = find(lines, /^1\.\s+Purpose\.\s+This instruction:$/), signed = find(lines, /^\s+RAY MABUS$/, body);
  const e2 = find(lines, /^\s+RESPONSIBILITIES$/, signed);
  rows.push({ id: "5239.3C", parent: "", title: "SECNAVINST 5239.3C: Department of the Navy Cybersecurity Policy", text: "", type: "Domain" });
  for (const c of treeOf(lines, "5239.3C", body, signed).children) emit(c, "5239.3C", `5239.3C ${c.label}`);
  rows.push({ id: "5239.3C E2", parent: "5239.3C", title: "Enclosure (2): Responsibilities", text: "", type: "Domain" });
  for (const c of treeOf(lines, "5239.3C E2", e2 + 1, lines.length).children) emit(c, "5239.3C E2", `5239.3C E2.${c.label}`);
}

// ---- SECNAV M-5239.3 ----
{
  const { raw, lines } = readLines(manPdf, { name: "M-5239.3", header: [/^\s+SECNAV M-5239\.3$/, /^\s+22 Apr 2022$/], footer: /^\s*(\d+-\d+|[ivx]+|[A-C]-\d+\s+Appendix [A-C])$/ });
  if (!/SECNAV M-5239\.3/.test(raw) || !/Cybersecurity\s+Manual/.test(raw) || !/22 Apr 2022/.test(raw)) { console.error(`${manPdf} doesn't look like SECNAV M-5239.3 (22 Apr 2022).`); process.exit(1); }
  // Table of contents: "CHAPTER 2 – CYBERSECURITY ORGANIZATION   2-1", then "3. Department of the Navy Chief Information
  // Officer" / "(DON CIO)   2-1" (an entry can run over two lines).
  const toc = [];
  const t0 = find(lines, /^\s+TABLE OF CONTENTS$/), t1 = find(lines, /^APPENDIX A - REFERENCES\s+A-1$/, t0);
  for (let i = t0, pend = ""; i < t1; i++) {
    const t = lines[i].trim();
    let m;
    if ((m = /^CHAPTER (\d+) – (.+?)\s+\d+-1$/.exec(t))) { toc.push({ n: Number(m[1]), title: m[2], paras: [] }); continue; }
    if (!toc.length || !t || t === PAGE) continue;
    const s = pend ? `${pend} ${t}` : t;
    if ((m = /^(\d+)\.\s+(.+?)\s{2,}\d+-\d+$/.exec(s))) { toc.at(-1).paras.push({ n: Number(m[1]), title: m[2] }); pend = ""; }
    else if (/^\d+\.\s/.test(s)) pend = s;
  }
  const starts = lines.map((l, i) => (/^\s+CHAPTER \d+:\s+\S/.test(l) ? i : -1)).filter((i) => i >= 0);
  const appA = find(lines, /^\s+APPENDIX A$/, starts.at(-1));
  if (starts.length !== 14 || toc.length !== 14) problems.push(`M-5239.3: ${starts.length} chapters, ${toc.length} in the table of contents`);
  rows.push({ id: "M-5239.3", parent: "", title: "SECNAV M-5239.3: Department of the Navy Cybersecurity Manual", text: "", type: "Domain" });
  starts.forEach((s, k) => {
    const [, n, title] = /CHAPTER (\d+):\s+(.+)$/.exec(lines[s]);
    const tc = toc[k];
    if (!tc || tc.n !== Number(n) || tc.title.replace(/\s+/g, " ") !== title.replace(/\s+/g, " ")) problems.push(`Chapter ${n} "${title}" vs table of contents "${tc?.title}"`);
    const cid = `M-5239.3 ${n}`;
    rows.push({ id: cid, parent: "M-5239.3", title: sectionTitle(title).replace(/\bDon\b/g, "DON").replace(/\/security\b/i, "/Security"), text: "", type: "Domain" });
    const root = treeOf(lines, cid, s + 1, k + 1 < starts.length ? starts[k + 1] : appA);
    if (root.children.map((c) => c.ord).join(",") !== tc?.paras.map((p) => p.n).join(",")) problems.push(`${cid}: paragraphs ${root.children.map((c) => c.ord)} vs table of contents ${tc?.paras.map((p) => p.n)}`);
    root.children.forEach((c, j) => {
      // The paragraph's title is the table of contents' entry; its text is what follows the title when the paragraph
      // starts with it ("1. Introduction. The DON CIO executes …"), else the whole paragraph ("1. The Following SECNAV
      // Directives are part of …").
      const tt = tc?.paras[j]?.title ?? "";
      const norm = (x) => x.replace(/\s+/g, " ").trim();
      const first = norm(c.paras[0]);
      let text = first;
      if (first === tt || first === `${tt}.`) text = "";
      else if (first.startsWith(`${tt}. `)) text = first.slice(tt.length + 2);
      emit(c, cid, `${cid}.${c.label}`, { title: tt, text });
    });
  });
}

// ---- Checks ----
const ids = new Set();
for (const r of rows) {
  if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`);
  if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`);
  if (!r.title && r.type === "Domain") problems.push(`${r.id}: heading without a title`);
  if (r.text.split("\n").some((l) => /^(SECNAVINST 5239\.3C|SECNAV M-5239\.3|2 May 16|22 Apr 2022)$|Enclosure \(\d\)$/.test(l))) problems.push(`${r.id}: header or footer text left in`);
  ids.add(r.id);
}
const counts = { "5239.3C": rows.filter((r) => r.type === "Requirement" && r.id.startsWith("5239.3C ")).length, "M-5239.3": rows.filter((r) => r.type === "Requirement" && r.id.startsWith("M-5239.3 ")).length };
const EXPECT = { "5239.3C": 86, "M-5239.3": 178 };
for (const [k, v] of Object.entries(EXPECT)) if (counts[k] !== v) problems.push(`${k}: ${counts[k]} requirements, expected ${v}`);
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); console.log(counts); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "secnav-5239.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${rows.filter((r) => r.type === "Requirement").length} requirements (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
