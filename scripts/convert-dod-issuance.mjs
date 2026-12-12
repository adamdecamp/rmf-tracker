// Rebuilds the bundled profiles of DoD issuances in the current format (a numbered "SECTION n:" per part, as the
// Directives Division has published them since 2017) from the PDFs on the DoD Issuances Website
// (https://www.esd.whs.mil/DD/):
//   node scripts/convert-dod-issuance.mjs <profile> <output folder> <pdf> [<pdf> …] [--report]
// The profiles (DOCS below):
//   dodi-8582.01   DoDI 8582.01, "Security of Non-DoD Information Systems Processing Unclassified Nonpublic DoD
//                  Information," December 9, 2019
//   dodi-5200.48   DoDI 5200.48, "Controlled Unclassified Information (CUI)," March 6, 2020
//   dod-8140       DoDD 8140.01, "Cyberspace Workforce Management," October 5, 2020, and DoDM 8140.03, "Cyberspace
//                  Workforce Qualification and Management Program," February 15, 2023 (give both PDFs, in that order)
// Reads each PDF with poppler's pdftotext -layout (poppler-utils), leaving out the running header at the top of each
// page ("DoDI 8582.01, December 9,2019") and the footer at its foot ("SECTION 2: RESPONSIBILITIES   4").
//
// The profile is the issuance's sections (SECTION 1: GENERAL ISSUANCE INFORMATION …), numbered as the issuance numbers
// them: each section is a heading, and so is each of its paragraphs (2.1. DOD CHIEF INFORMATION OFFICER (CIO).) that
// has items under it; its items (2.1.a., 3.3.a.(1) …, the IDs the issuance's own cross-references use: "Paragraph
// 3.2.a.(7)") are its requirements. An item whose first paragraph is only a title-case lead ("a. Cyber Incident
// Reporting Requirement.") and that has items under it is a heading too, and its items are the requirements. A
// requirement's own sub-items stay in its text, one per line, with the issuance's markers. Paragraphs are titled as the
// table of contents titles them (it gives their capitalization: "DoD Chief Information Officer (CIO)"). The cover page,
// table of contents, glossary and references are left out. In a profile of more than one issuance, each issuance is a
// heading and its IDs start with its number ("8140.03 3.2.a").
// A table or figure goes in the text of the item before it, after a line with its caption: a table (read from the
// words' positions, pdftotext -bbox, and its ruling lines, which pdftocairo -svg draws as thin filled rectangles) one
// row per line, each cell labeled with its column heading as printed; a figure's printed text line by line. A figure
// that is only a picture is its caption alone.
// Checks: each list is numbered or lettered in order, every paragraph in the table of contents is found in order with
// the same title, no header or footer text is left in, and the counts in DOCS. --report lists the line-end hyphens that
// were kept and each document's counts.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { paragraphs as paras, join as joinWith, lead, sectionTitle, csv, PAGE } from "./directive-text.mjs";

const DOCS = {
  "dodi-8582.01": { file: "dodi-8582-01.csv", docs: [{ name: "DoDI 8582.01", title: /SECURITY OF NON-DOD INFORMATION SYSTEMS PROCESSING\s+UNCLASSIFIED NONPUBLIC DOD INFORMATION/, header: /^\s*DoDI 8582\.01, December 9, ?2019\s*$/, effective: /Effective:\s+December 9, 2019/, sections: 3, tables: 1, figures: 0, requirements: 33 }] },
  "dodi-5200.48": { file: "dodi-5200-48.csv", docs: [{ name: "DoDI 5200.48", title: /CONTROLLED UNCLASSIFIED INFORMATION \(CUI\)/, header: /^\s*DoDI 5200\.48, March 6, 2020\s*$/, effective: /Effective:\s+March 6, 2020/, sections: 5, tables: 2, figures: 3, requirements: 148 }] },
  // DoDM 8140.03 Figure 1 (Sample Work Role Qualification Matrix) is a picture: its caption alone is kept, in 3.1.d.
  "dod-8140": { file: "dod-8140.csv", docs: [
    { name: "DoDD 8140.01", prefix: "8140.01", title: /CYBERSPACE WORKFORCE MANAGEMENT/, header: /^\s*DoDD 8140\.01, October 5, 2020\s*$/, effective: /Effective:\s+October 5, 2020/, sections: 2, tables: 0, figures: 0, requirements: 68 },
    { name: "DoDM 8140.03", prefix: "8140.03", title: /CYBERSPACE WORKFORCE QUALIFICATION AND\s+MANAGEMENT PROGRAM/, header: /^\s*DoDM 8140\.03, February 15, 2023\s*$/, effective: /Effective:\s+February 15, 2023/, sections: 5, tables: 0, figures: 1, requirements: 120,
      // Printed "Position or Billet Held-" / "Primary." across a line break; the issuance prints the two lines after it as
      // "Held- Additional 1." and "Held- Additional 2.", so the space is kept.
      fixes: [["Billet Held-Primary.", "Billet Held- Primary."]] },
  ] },
};

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const report = process.argv.includes("--report");
const [key, out, ...pdfs] = args;
const spec = DOCS[key];
if (!spec || !out || pdfs.length !== spec.docs.length) { console.error(`Usage: node scripts/convert-dod-issuance.mjs <${Object.keys(DOCS).join("|")}> <output folder> <pdf> [<pdf> …] [--report]`); process.exit(1); }

const problems = [], hyphens = [], rows = [], counts = {};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dod-issuance-"));

// ---- One issuance ----
function convert(doc, pdf) {
  const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
  const cover = raw.slice(0, raw.indexOf("\f"));
  if (!doc.title.test(cover) || !doc.effective.test(cover) || !cover.includes(doc.name.replace(/^DoD(.)/, (_, c) => `DOD ${{ I: "INSTRUCTION", D: "DIRECTIVE", M: "MANUAL" }[c]}`))) { console.error(`${pdf} doesn't look like ${doc.name}.`); process.exit(1); }
  const P = (id) => (doc.prefix ? `${doc.prefix} ${id}` : id);
  const first = rows.length;

  // Lines, with the header and footer of each page left out, PAGE between pages, and each line's page in pageOf.
  const lines = [], pageOf = [];
  raw.split("\f").forEach((page, p) => {
    const L = page.split("\n").map((l) => l.replace(/\s+$/, ""));
    while (L.length && !L.at(-1)) L.pop();
    if (p > 0) {
      const top = L.findIndex((l) => l);
      if (top >= 0 && doc.header.test(L[top])) L.splice(0, top + 1);
      else if (L.length) problems.push(`${doc.name} page ${p + 1}: no running header`);
      if (L.length && /^\S.*\S\s{3,}\d{1,3}$/.test(L.at(-1))) L.pop();
      else if (L.length) problems.push(`${doc.name} page ${p + 1}: no footer`);
      while (L.length && !L[0]) L.shift();
      while (lines.length && !lines.at(-1)) { lines.pop(); pageOf.pop(); }
      lines.push(PAGE); pageOf.push(p + 1);
    }
    for (const l of L) { lines.push(l); pageOf.push(p + 1); }
  });

  // ---- Table of contents: paragraph titles ----
  const tocStart = lines.findIndex((l) => /^\s*TABLE OF CONTENTS\s*$/.test(l));
  const toc = [];
  for (let i = tocStart + 1, pend = ""; i < lines.length && !/^\s*SECTION 1: GENERAL ISSUANCE INFORMATION\s*$/.test(lines[i]); i++) {
    const t = lines[i].trim();
    if (!t || t === PAGE) continue;
    if (/^(\d+\.\d+)\.\s/.test(t) || pend) {
      const s = (pend ? pend + " " : "") + t;
      const m = /^(\d+\.\d+)\.\s+(.*?)\s*\.{3,}\s*\d+$/.exec(s) ?? /^(\d+\.\d+)\.\s+(.*?)\s*\d+$/.exec(s.includes("....") ? s : "");
      if (m) { toc.push({ id: m[1], title: m[2].replace(/\.$/, "") }); pend = ""; } else pend = s;
    }
  }
  if (!toc.length) problems.push(`${doc.name}: no paragraphs found in the table of contents`);

  // ---- Sections ----
  const isSection = (l) => /^\s*SECTION \d+: [A-Z]/.test(l) && !/\.{4}/.test(l);
  const end = lines.findIndex((l, i) => i > tocStart && /^\s*(GLOSSARY|REFERENCES|APPENDIX)\s*$/.test(l));
  const starts = lines.map((l, i) => (i > tocStart && i < end && isSection(l) ? i : -1)).filter((i) => i >= 0);
  if (starts.length !== doc.sections) problems.push(`${doc.name}: ${starts.length} sections, expected ${doc.sections}`);
  if (doc.prefix) rows.push({ id: doc.prefix, parent: "", title: doc.name + ": " + sectionTitle(doc.title.source.replace(/\\s\+/g, " ").replace(/\\/g, "")).replace(/\bDod\b/g, "DoD"), text: "", type: "Domain" });
  const tables = [], figures = [];
  let tocAt = 0;
  starts.forEach((s, k) => {
    const n = Number(/SECTION (\d+):/.exec(lines[s])[1]);
    if (n !== k + 1) problems.push(`${doc.name}: SECTION ${n} where ${k + 1} was expected`);
    let title = /SECTION \d+: (.*)$/.exec(lines[s])[1].trim(), i = s + 1;
    // A section title can run on to the next line: "SECTION 3: CYBERSPACE WORKFORCE STRUCTURE AND" / "QUALIFICATION PROGRAM".
    while (i < lines.length && lines[i].trim() && /^[A-Z ,&()-]+$/.test(lines[i].trim())) title += " " + lines[i++].trim();
    const to = k + 1 < starts.length ? starts[k + 1] : end;
    const sid = P(String(n));
    rows.push({ id: sid, parent: doc.prefix ?? "", title: sectionTitle(title).replace(/\bDod\b/g, "DoD").replace(/\bCui\b/g, "CUI"), text: "", type: "Domain" });
    const blocks = cutBlocks(lines, pageOf, i, to, doc, pdf, tables, figures);
    const root = treeOf(lines, i, to, n, doc, blocks);
    if (root.paras.length) rows.at(-1).text = root.paras.join("\n");
    for (const c of root.children) {
      // A paragraph is titled from the table of contents, which must list it, in order, with the same words.
      const t = toc[tocAt++];
      const m = /^([^a-z]+?)(?:\.\s+(.*)|\.?)$/s.exec(c.paras[0]);
      if (!t || t.id !== c.label) problems.push(`${doc.name} ${c.label}: table of contents has ${t?.id} here`);
      if (!m) { problems.push(`${doc.name} ${c.label}: no capitalized title: ${c.paras[0].slice(0, 60)}`); continue; }
      const norm = (x) => x.toUpperCase().replace(/[^A-Z0-9&()]/g, "");
      if (t && norm(t.title) !== norm(m[1])) problems.push(`${doc.name} ${c.label}: title "${m[1]}" vs table of contents "${t.title}"`);
      const text = [m[2] ?? "", ...c.paras.slice(1)].filter(Boolean).join("\n");
      emit(c, sid, P(c.label), t?.title ?? m[1], text, true);
    }
  });
  if (tocAt !== toc.length) problems.push(`${doc.name}: ${toc.length - tocAt} table of contents paragraphs not found`);
  if (tables.length !== doc.tables) problems.push(`${doc.name}: ${tables.length} tables, expected ${doc.tables}`);
  if (figures.length !== doc.figures) problems.push(`${doc.name}: ${figures.length} figures, expected ${doc.figures}`);
  counts[doc.name] = rows.slice(first).filter((r) => r.type === "Requirement").length;
  for (const [a, b] of doc.fixes ?? []) {
    const r = rows.slice(first).filter((r) => r.text.includes(a));
    if (r.length !== 1) problems.push(`${doc.name}: fix "${a}" found in ${r.length} rows`); else r[0].text = r[0].text.replace(a, b);
  }
  if (doc.requirements && counts[doc.name] !== doc.requirements) problems.push(`${doc.name}: ${counts[doc.name]} requirements, expected ${doc.requirements}`);
  for (const r of rows) if (r.text.split("\n").some((l) => doc.header.test(l) || /^SECTION \d+: .*\s\d+$/.test(l))) problems.push(`${r.id}: header or footer text left in`);

  // A paragraph or item with items under it is a heading when it is a paragraph (N.M.) or its first paragraph is a
  // title alone; otherwise it is a requirement holding its items.
  function emit(n, parent, id, title, text, isPara) {
    if (!isPara) {
      // A lead that stops inside an abbreviation ("Other Executive Branch Agencies in the U.S. Government have …") isn't a title.
      let l = lead(n.paras[0]);
      if (/\b[A-Z]\.[A-Z]$/.test(l.title)) l = { title: "", text: n.paras[0] };
      ({ title } = l); text = [l.text, ...n.paras.slice(1)].filter(Boolean).join("\n");
      if (n.children.length && title && !l.text) {
        rows.push({ id, parent, title, text, type: "Domain" });
        for (const c of n.children) emit(c, id, `${id}.${c.label}`);
        return;
      }
    }
    if (isPara && n.children.length) {
      rows.push({ id, parent, title, text, type: "Domain" });
      for (const c of n.children) emit(c, id, `${id}.${c.label}`);
      return;
    }
    rows.push({ id, parent, title, text: [text, ...flat(n)].filter(Boolean).join("\n"), type: "Requirement" });
  }
}
const flat = (n) => n.children.flatMap((c) => [`${c.label}${/^\d+$|^[a-z]$/.test(c.label) ? "." : ""} ${c.paras.join("\n")}`, ...flat(c)]);

// ---- Items ----
// Levels: 1 "2.1." (a paragraph of section 2), 2 "a.", 3 "(1)", 4 "(a)", 5 "1.", 6 "a." (under a "1.", indented
// further than a section's letters). Labels are as the issuance cites them: "a", "(1)", "(a)", "1", "a".
function markerOf(t, indent, stack, section) {
  let m;
  if ((m = /^(\d+)\.(\d+)\.\s+(?=\S)/.exec(t))) return Number(m[1]) === section ? { level: 1, label: `${m[1]}.${m[2]}`, ord: Number(m[2]), rest: t.slice(m[0].length) } : null;
  if ((m = /^([a-z])\.\s+(?=\S)/.exec(t))) {
    const deep = stack.some((s) => s.level >= 5) && indent > 10;
    return { level: deep ? 6 : 2, label: m[1], ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  }
  if ((m = /^\((\d+)\)\s+(?=\S)/.exec(t))) return { level: 3, label: `(${m[1]})`, ord: Number(m[1]), rest: t.slice(m[0].length) };
  if ((m = /^\(([a-z])\)\s+(?=\S)/.exec(t))) return { level: 4, label: `(${m[1]})`, ord: m[1].charCodeAt(0) - 96, rest: t.slice(m[0].length) };
  if ((m = /^(\d+)\.\s+(?=\S)/.exec(t))) return { level: 5, label: m[1], ord: Number(m[1]), rest: t.slice(m[0].length) };
  return null;
}

function treeOf(lines, from, to, section, doc, blocks) {
  const root = { level: 0, label: "", children: [], paras: [] };
  const stack = [root];
  for (const p of paras(lines, from, to)) {
    const t = joinWith(p.lines, hyphens);
    const b = /^\u0000BLOCK(\d+)$/.exec(t);
    if (b) { stack.at(-1).paras.push(...blocks[Number(b[1])]); continue; }
    const depth = stack.at(-1).level;
    const m = markerOf(t, p.indent, stack, section);
    const fits = m && (stack.slice(1).some((s) => s.level === m.level) || m.level === depth + 1 || (m.level > depth && m.ord === 1));
    if (!fits) { stack.at(-1).paras.push(t); continue; }
    while (stack.at(-1).level >= m.level) stack.pop();
    const parent = stack.at(-1);
    const prev = parent.children.at(-1);
    const want = prev ? prev.ord + 1 : 1;
    if (m.ord !== want) problems.push(`${doc.name} line ${p.line}: ${m.label} where ${want} was expected`);
    const item = { level: m.level, label: m.label, ord: m.ord, paras: [m.rest], children: [] };
    parent.children.push(item);
    stack.push(item);
  }
  return root;
}

// ---- Tables and figures ----
// A caption ("Table 1. Basic Safeguarding Requirements", "Figure 2. CUI Designation Indicator …") and what follows it,
// up to the next paragraph that starts with an item marker or the end of the page, is cut out of lines and replaced
// by a marker paragraph; blocks[k] holds the text that goes in the item before it.
function cutBlocks(lines, pageOf, from, to, doc, pdf, tables, figures) {
  const blocks = [];
  for (let i = from; i < to; i++) {
    const c = /^\s{10,}(Table|Figure) (\d+)[.:]\s+(\S.*)$/.exec(lines[i]);
    if (!c) continue;
    let j = i + 1;
    for (; j < to && lines[j] !== PAGE; j++) {
      const t = lines[j].trim();
      if (t && !lines[j - 1].trim() && (/^(\d+\.\d+\.|[a-z]\.|\(\d+\)|\([a-z]\)|\d+\.)\s/.test(t) || /^SECTION \d+:/.test(t))) break;
    }
    const caption = `${c[1]} ${c[2]}. ${c[3].trim()}`;
    let text;
    if (c[1] === "Table") { tables.push(caption); text = [caption, ...tableRows(pdf, pageOf[i], c[3].trim(), doc)]; }
    else {
      figures.push(caption);
      text = [caption, ...lines.slice(i + 1, j).map((l) => l.trim()).filter((l) => l && l !== PAGE)];
    }
    blocks.push(text);
    lines.splice(i, j - i, "", `\u0000BLOCK${blocks.length - 1}`, ...Array(j - i - 2).fill(""));
    i = j - 1;
  }
  return blocks;
}

// A table's rows, one line each: "Heading: cell; Heading: cell" (an empty cell left out), read from the page's words and ruling lines. The
// first row (under the caption) is the column headings.
function tableRows(pdf, page, caption, doc) {
  const html = execFileSync("pdftotext", ["-bbox", "-f", String(page), "-l", String(page), pdf, "-"], { maxBuffer: 1 << 26 }).toString("utf8");
  const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
  const words = [...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((m) => ({ x: +m[1], y: +m[2], x2: +m[3], y2: +m[4], t: ent(m[5]) }));
  const f = path.join(tmp, `p${page}.svg`);
  execFileSync("pdftocairo", ["-svg", "-f", String(page), "-l", String(page), pdf, f]);
  const svg = fs.readFileSync(f, "utf8");
  const H = [], V = [];
  for (const m of svg.slice(svg.indexOf("</defs>")).matchAll(/<path [^>]*d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) Z/g)) {
    const xs = [m[1], m[3], m[5], m[7]].map(Number), ys = [m[2], m[4], m[6], m[8]].map(Number);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (Math.min(w, h) > 1.5) continue;
    if (w > h) H.push({ at: (Math.min(...ys) + Math.max(...ys)) / 2, a: Math.min(...xs), b: Math.max(...xs) });
    else V.push({ at: (Math.min(...xs) + Math.max(...xs)) / 2, a: Math.min(...ys), b: Math.max(...ys) });
  }
  // The caption's words, then the table's rules below it.
  const capWords = caption.split(/\s+/);
  const cap = words.find((w, k) => w.t === capWords[0] && words.slice(k + 1, k + capWords.length).map((x) => x.t).join(" ") === capWords.slice(1).join(" "));
  if (!cap) { problems.push(`${doc.name} page ${page}: caption "${caption}" not found in the words`); return []; }
  const cluster = (xs) => xs.sort((a, b) => a - b).reduce((acc, x) => (acc.length && x - acc.at(-1) < 1.5 ? acc : [...acc, x]), []);
  const left = Math.min(...H.filter((r) => r.at > cap.y2).map((r) => r.a)), right = Math.max(...H.filter((r) => r.at > cap.y2).map((r) => r.b));
  // Row rules run across the whole table (pieces of one rule are joined); column rules are the vertical rules inside it.
  const ys = cluster([...new Set(H.filter((r) => r.at > cap.y2).map((r) => r.at))]).filter((y) => {
    const segs = H.filter((r) => Math.abs(r.at - y) < 1.5).sort((a, b) => a.a - b.a);
    let reach = left;
    for (const s of segs) if (s.a <= reach + 1.5) reach = Math.max(reach, s.b);
    return reach >= right - 1.5;
  });
  const xs = cluster([...new Set(V.filter((r) => r.a > cap.y2 - 2).map((r) => r.at))]);
  if (ys.length < 3 || xs.length < 3) { problems.push(`${doc.name} page ${page}: table rules not found (${ys.length} rows, ${xs.length} columns)`); return []; }
  // A row's columns are those whose rules cross it: a row with no inner rules is one cell across the table (a note).
  const edges = (r) => xs.filter((x) => V.some((v) => Math.abs(v.at - x) < 1.5 && v.a <= (ys[r] + ys[r + 1]) / 2 && v.b >= (ys[r] + ys[r + 1]) / 2));
  const cell = (r, x1, x2) => {
    const ws = words.filter((w) => (w.y + w.y2) / 2 > ys[r] && (w.y + w.y2) / 2 < ys[r + 1] && (w.x + w.x2) / 2 > x1 && (w.x + w.x2) / 2 < x2);
    for (const w of ws) if (w.x < x1 - 1 || w.x2 > x2 + 1) problems.push(`${doc.name} page ${page}: table word "${w.t}" crosses a column rule`);
    const ls = [];
    for (const w of ws.sort((a, b) => a.y2 - b.y2 || a.x - b.x)) { const l = ls.find((l) => Math.abs(l.y2 - w.y2) < 2.5); if (l) l.w.push(w); else ls.push({ y2: w.y2, w: [w] }); }
    return ls.length ? joinWith(ls.map((l) => l.w.map((w) => w.t).join(" ")), hyphens) : "";
  };
  const cells = (r) => { const e = edges(r); return e.slice(0, -1).map((x, c) => cell(r, x, e[c + 1])); };
  const heads = cells(0);
  if (heads.length !== xs.length - 1) problems.push(`${doc.name} page ${page}: table heading row has ${heads.length} cells`);
  const out = [];
  for (let r = 1; r < ys.length - 1; r++) {
    const cs = cells(r);
    if (cs.length === 1) out.push(cs[0]);
    else if (cs.length === heads.length) out.push(heads.map((h, c) => (cs[c] ? `${h}: ${cs[c]}` : "")).filter(Boolean).join("; "));
    else problems.push(`${doc.name} page ${page}: table row ${r} has ${cs.length} cells`);
  }
  return out;
}

// ---- Checks and output ----
spec.docs.forEach((doc, k) => convert(doc, pdfs[k]));
const ids = new Set();
for (const r of rows) {
  if (ids.has(r.id)) problems.push(`duplicate ID ${r.id}`);
  if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: parent ${r.parent} not seen`);
  if (!r.title && r.type === "Domain") problems.push(`${r.id}: heading without a title`);
  ids.add(r.id);
}
if (report) { console.log(`Kept line-end hyphens (${hyphens.length}):`); for (const h of hyphens) console.log("  " + h); console.log(counts); }
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, spec.file);
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.filter((r) => r.type === "Domain").length} headings, ${rows.filter((r) => r.type === "Requirement").length} requirements (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
