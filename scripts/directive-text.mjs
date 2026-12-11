// Reads a DOE or NNSA directive (an Order or a supplemental directive) as numbered text, for the profile converters
// (scripts/convert-doe-o205-1d.mjs, scripts/convert-nnsa-sd205-1.mjs). Uses poppler's pdftotext -layout
// (poppler-utils): these PDFs' tags split words, or they have none, so the text is read by line.
//
// Directives number their paragraphs 1. → a. → (1) → (a) → 1 → a → i. → •. A paragraph (a run of non-blank lines)
// that starts with a marker that fits (see tree) starts an item; any other paragraph continues the item before it.
// The order of each list is checked.
import { execFileSync } from "node:child_process";

// Lines of the PDF's text, with the lines at the top of each page that isHeader matches (running headers) left out,
// and PAGE between pages.
export const PAGE = "\f";
// A footnote at the foot of a page (its number alone on a line at the margin, then its text at the margin) is taken
// out into footnotes.
export function layoutLines(pdf, isHeader) {
  const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
  const lines = [], footnotes = [];
  raw.split("\f").forEach((page, p) => {
    const L = page.split("\n");
    while (L.length && !L.at(-1).trim()) L.pop();
    const fn = L.findLastIndex((l) => /^\d{1,2}$/.test(l));
    if (fn > 0 && !L[fn - 1].trim() && L.slice(fn + 1).length && L.slice(fn + 1).every((l) => /^\s?\S/.test(l))) {
      footnotes.push({ n: Number(L[fn]), page: p + 1, text: L.slice(fn + 1).map((l) => l.trim()).join(" ") });
      L.length = fn;
    }
    if (p > 0) {
      while (L.length && (isHeader(L[0]) || !L[0].trim())) L.shift();
      while (lines.length && !lines.at(-1)) lines.pop();
      lines.push(PAGE);
    }
    for (const l of L) lines.push(l.replace(/\s+$/, ""));
  });
  return { raw, lines, footnotes };
}

export function paragraphs(lines, from, to) {
  const P = [];
  let cur = null;
  for (let i = from; i < to; i++) {
    // A paragraph runs on over a page break when its last line has no closing punctuation and the next page doesn't
    // start a new item ("… a cooperative effort among" / "procurement, cybersecurity, …").
    if (lines[i] === PAGE) { if (cur && (/[.:;]$/.test(cur.lines.at(-1)) || MARK.test(lines[i + 1]?.trim() ?? ""))) cur = null; continue; }
    const t = lines[i].trim();
    if (!t) { cur = null; continue; }
    if (cur) { cur.lines.push(t); continue; }
    cur = { line: i + 1, indent: lines[i].length - lines[i].trimStart().length, lines: [t] };
    P.push(cur);
  }
  return P;
}

// Joins a paragraph's lines. A line-end hyphen is kept (these directives break lines at real hyphens: E-CSPP,
// bi-directional); each is recorded in hyphens so --report can list them.
export function join(ls, hyphens = []) {
  let s = ls[0];
  for (const l of ls.slice(1)) {
    if (/\S-$/.test(s) && !/-\s*-$/.test(s)) { hyphens.push(`${s.split(" ").at(-1)}${l.split(" ")[0]}`); s += l; } else s += " " + l;
  }
  return s;
}

const MARK = /^(\d+)\.\s+(?=[A-Z])|^([a-z])\.\s+|^\((\d+)\)\s+|^\(([a-z])\)\s+|^(\d+)\s+(?=\S)|^([a-z])\s+(?=[A-Z])|^([ivx]+)\.\s+|^(•)\s+/;
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
// Level of a marker: 0 "1." (section), 1 "a.", 2 "(1)", 3 "(a)", 4 "1", 5 "a", 6 "i.", 7 "•". "i." and the like are
// roman numerals under a bare letter (level 5), and letters at level 1 otherwise.
export function marker(t, depth) {
  const m = MARK.exec(t);
  if (!m) return null;
  const rest = t.slice(m[0].length);
  if (m[1]) return { level: 0, label: m[1], ord: Number(m[1]), rest };
  if (m[2]) {
    if (m[2] === "i" && depth >= 5) return { level: 6, label: "i.", ord: 1, rest, roman: true };
    return { level: 1, label: m[2], ord: m[2].charCodeAt(0) - 96, rest };
  }
  if (m[3]) return { level: 2, label: `(${m[3]})`, ord: Number(m[3]), rest };
  if (m[4]) return { level: 3, label: `(${m[4]})`, ord: m[4].charCodeAt(0) - 96, rest };
  if (m[5]) return { level: 4, label: m[5], ord: Number(m[5]), rest };
  if (m[6]) return { level: 5, label: m[6], ord: m[6].charCodeAt(0) - 96, rest };
  if (m[7]) return ROMAN.includes(m[7]) && depth >= 5 ? { level: 6, label: `${m[7]}.`, ord: ROMAN.indexOf(m[7]) + 1, rest, roman: true } : null;
  return { level: 7, label: "•", ord: 0, rest };
}

// A tree of the items in lines [from, to). Items at firstLevel and below are recognized; text before the first item
// is the root's. Lists out of order are reported to problems unless exempt(marker) says the directive numbers it so.
export function tree(lines, { name, from, to, firstLevel = 0, problems, hyphens, exempt = () => false }) {
  const root = { level: firstLevel - 1, label: "", children: [], paras: [] };
  const stack = [root];
  for (const p of paragraphs(lines, from, to)) {
    const t = join(p.lines, hyphens);
    const depth = stack.at(-1).level;
    const m = romanOrLetter(t, p.indent, stack) ?? marker(t, depth);
    // An item fits as the next of an open list, or as the first of a list under the current item. A list may skip a
    // level ("h. Governance." straight to "(a)" in NNSA SD 205.1), as long as it starts at its first item.
    const fits = m && m.level >= firstLevel && (stack.slice(1).some((s) => s.level === m.level) || m.level === depth + 1 || (m.level > depth && m.ord === 1));
    if (!fits) { stack.at(-1).paras.push(t); continue; }
    while (stack.at(-1).level >= m.level) stack.pop();
    const parent = stack.at(-1);
    const item = { level: m.level, label: m.label, ord: m.ord, roman: m.roman, paras: [m.rest], children: [], line: p.line, indent: p.indent };
    if (m.level > 0 && m.level < 7) {
      const prev = parent.children.at(-1);
      const want = prev ? prev.ord + 1 : 1;
      if (m.ord !== want && !exempt(m)) problems.push(`${name} line ${p.line}: ${m.label} where ${want} was expected`);
    }
    parent.children.push(item);
    stack.push(item);
  }
  return root;
}

// "i.", "v.", "x." and the like: a roman numeral under any item (NNSA SD 205.1 puts them under (a) items too), or a
// letter at level 1. A roman numeral continues an open list of them or starts one under the current item; where a
// letter would also fit (the next letter at level 1), the indentation decides: within 4 columns of that list's
// letters is a letter.
function romanOrLetter(t, indent, stack) {
  const rm = /^([ivx]+)\.\s+/.exec(t);
  if (!rm || !ROMAN.includes(rm[1])) return null;
  const v = ROMAN.indexOf(rm[1]) + 1, rest = t.slice(rm[0].length);
  const openRoman = [...stack].reverse().find((s) => s.roman);
  const continues = openRoman && openRoman.ord + 1 === v;
  if (!continues && v !== 1) return null;
  const letter = rm[1].length === 1 ? rm[1].charCodeAt(0) - 96 : 0;
  const l1 = stack.find((s) => s.level === 1);
  if (letter && l1 && l1.ord + 1 === letter && Math.abs(indent - l1.indent) <= 4) return null;
  if (stack.at(-1).level < 1) return null;
  return { level: continues ? openRoman.level : stack.at(-1).level + 1, label: `${rm[1]}.`, ord: v, rest, roman: true };
}

const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "of", "on", "or", "that", "the", "to", "with"]);
const titleCase = (s) => s.split(/\s+/).every((w) => { const x = w.replace(/^[(“"]+|[)”",:;.]+$/g, ""); return !x || SMALL.has(x) || !/^[a-z]/.test(x); });
// A title-case lead up to a full stop ("Endpoints.", "Warning Banner. DOE, NNSA, …"), or a short title-case paragraph
// with no full stop, is the title; the rest stays as text.
export function lead(t) {
  const m = /^(.{2,110}?)\.(?:\s+(.*))?$/s.exec(t);
  if (m && titleCase(m[1]) && !/\b(must|shall|will)\b/.test(m[1])) return { title: m[1], text: m[2] ?? "" };
  if (t.length <= 110 && !/[.:;]$/.test(t) && titleCase(t)) return { title: t, text: "" };
  return { title: "", text: t };
}
// "GENERAL REQUIREMENTS" → "General Requirements", "BRING YOUR OWN DEVICE (BYOD)" → "Bring Your Own Device (BYOD)".
export const sectionTitle = (t) => t.toLowerCase().replace(/(^|\s|\()([a-z])/g, (_, s, c) => s + c.toUpperCase()).replace(/\b(And|Of|For|The|A|To|In|Over)\b/g, (w) => w.toLowerCase()).replace(/\((\w+)\)/, (w) => w.toUpperCase()).replace(/^./, (c) => c.toUpperCase());

// Profile rows for an item and the items under it. An item at reqLevel or deeper, or one with nothing under it, is a
// requirement, and the items under it stay in its text, one per line with their markers; the others are headings.
// A section (level 0) is titled with its capitalized heading; titleOf can title other items first.
export function rowsFor(n, parentId, idOf, { reqLevel, rows, titleOf = () => null, maxHeading = 120 }) {
  const id = idOf(n);
  const isReq = n.level >= reqLevel || !n.children.length;
  let title = "", text = n.paras.join("\n");
  const own = titleOf(n, text);
  if (own) ({ title, text } = own);
  else if (n.level === 0 && /^[A-Z][A-Z ()]+[A-Z)](\.\s|\.?$)/s.test(text)) {
    const m = /^([A-Z][A-Z ()]+[A-Z)])\.?(?:\s+(.*))?$/s.exec(text);
    title = sectionTitle(m[1]); text = m[2] ?? "";
  } else ({ title, text } = lead(text));
  // A heading with no title-case lead ("To implement the DOE Cybersecurity Program, the following must be developed
  // and maintained:") is titled with its whole sentence.
  if (!isReq && !title && text.length <= maxHeading) { title = text.replace(/:$/, ""); text = ""; }
  if (isReq) {
    rows.push({ id, parent: parentId, title, text: [text, ...flat(n)].filter(Boolean).join("\n"), type: "Requirement" });
    return;
  }
  rows.push({ id, parent: parentId, title, text, type: "Domain" });
  for (const c of n.children) rowsFor(c, id, (x) => id + (x.level === 1 ? `.${x.label}` : x.label), { reqLevel, rows, titleOf, maxHeading });
}
const flat = (n) => n.children.flatMap((c) => [`${c.label} ${c.paras.join("\n")}`, ...flat(c)]);

// RAMP's profile import sheet.
export function csv(rows) {
  const q = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return ["ID,Parent,Title,Text,Type", ...rows.map((r) => [r.id, r.parent, r.title, r.text, r.type].map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n";
}
