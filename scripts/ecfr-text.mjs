// Reads eCFR XML (the "full" export from https://www.ecfr.gov/api/versioner/v1/full/<date>/title-<n>.xml?part=<p>)
// into sections and their numbered paragraphs, for the converters that bundle a regulation as a framework profile.
//
// eCFR numbers paragraphs (a), (1), (i), (A), (1 in italics), (i in italics); a <P> can open with several at once,
// as in "(1)(i) Standard: …". Each designator is placed where it continues the numbering: a sibling of an open
// paragraph or the first child of the deepest one. Where both read the same ("(i)" after "(h)(3)"), the child wins.
// A paragraph with no designator continues the one before it. A leading italic heading ("Standard: Security
// management process.") becomes the paragraph's title. Text is otherwise kept as eCFR has it, tags removed.
import fs from "node:fs";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENT[e]);
export const strip = (s) => decode(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

// ---- Designators ----
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx", "xxi", "xxii", "xxiii", "xxiv", "xxv", "xxvi", "xxvii", "xxviii", "xxix", "xxx"];
const LOWER = [..."abcdefghijklmnopqrstuvwxyz"].concat([..."abcdefghijklmnopqrstuvwxyz"].map((c) => c + c));
const UPPER = LOWER.slice(0, 26).map((c) => c.toUpperCase()).concat(LOWER.slice(26).map((c) => c.toUpperCase()));
const DIGITS = Array.from({ length: 200 }, (_, i) => String(i + 1));
// The order eCFR nests them in; italic ones are marked with a leading "*".
export const TYPES = [
  { name: "lower", seq: LOWER, italic: false },
  { name: "digit", seq: DIGITS, italic: false },
  { name: "roman", seq: ROMAN, italic: false },
  { name: "upper", seq: UPPER, italic: false },
  { name: "idigit", seq: DIGITS, italic: true },
  { name: "iroman", seq: ROMAN, italic: true },
];
const LEAD = /^\s*\(\s*(<I>)?\s*([A-Za-z0-9]+)\s*(<\/I>)?\s*\)/;

/** The designators a <P>'s markup opens with, and the rest of its markup. */
export function designators(xml) {
  const out = [];
  let rest = xml, m;
  while ((m = LEAD.exec(rest))) { out.push({ v: m[2], italic: !!m[1] }); rest = rest.slice(m[0].length); }
  // eCFR sometimes italicizes the whole "(1)" as <I>(1)</I>.
  while ((m = /^\s*<I>\s*\(([0-9]+|[ivx]+)\)\s*<\/I>/.exec(rest))) { out.push({ v: m[1], italic: true }); rest = rest.slice(m[0].length); }
  return { des: out, rest };
}

const fits = (type, d) => type.italic === d.italic && type.seq.includes(d.v);
const after = (type, v) => type.seq[type.seq.indexOf(v) + 1];

/** Where designator d goes, given the open paragraphs (stack of { type, v }): the new depth and type, or null. */
export function place(stack, d) {
  const cands = [];
  stack.forEach((s, i) => { if (fits(TYPES[s.type], d) && after(TYPES[s.type], s.v) === d.v) cands.push({ depth: i, type: s.type }); });
  const childType = stack.length ? stack[stack.length - 1].type + 1 : null;
  if (stack.length === 0) TYPES.forEach((t, k) => { if (fits(t, d) && t.seq[0] === d.v) cands.push({ depth: 0, type: k }); });
  else if (childType < TYPES.length && fits(TYPES[childType], d) && TYPES[childType].seq[0] === d.v) cands.push({ depth: stack.length, type: childType });
  if (!cands.length) return null;
  return cands.reduce((a, b) => (b.depth > a.depth ? b : a));
}

// ---- Sections ----
const SKIP = new Set(["CITA", "AUTH", "SOURCE", "SECAUTH", "EDNOTE", "EFFDNOT", "APPRO", "NOTE", "HEAD"]);

/** Every section (DIV8) in the XML, with its subpart (DIV6) and the order of its elements. */
export function sections(xml) {
  const out = [];
  const subRe = /<DIV6 N="([^"]+)" TYPE="SUBPART"[^>]*>\s*<HEAD>([\s\S]*?)<\/HEAD>/g;
  const subs = [];
  let m;
  while ((m = subRe.exec(xml))) subs.push({ at: m.index, n: m[1], head: strip(m[2]) });
  const secRe = /<DIV8 N="([^"]+)" TYPE="SECTION"[^>]*>([\s\S]*?)<\/DIV8>/g;
  while ((m = secRe.exec(xml))) {
    const sub = subs.filter((s) => s.at < m.index).pop() ?? null;
    const body = m[2];
    const head = strip((/<HEAD>([\s\S]*?)<\/HEAD>/.exec(body) ?? ["", ""])[1]);
    const els = [], other = new Set();
    const elRe = /<([A-Z0-9]+)(\s[^>]*)?>([\s\S]*?)<\/\1>/g;
    let e;
    while ((e = elRe.exec(body))) {
      if (e[1] === "P" || e[1] === "FP") els.push(e[3]);
      else if (!SKIP.has(e[1])) other.add(e[1]);
    }
    out.push({ n: m[1], head, subpart: sub, els, other: [...other] });
  }
  return out;
}

/** The section's heading without its "§ 164.308" number: "Administrative safeguards". */
export const sectionTitle = (s) => s.head.replace(/^§+\s*[\d.]+[-\d.]*\s*/, "").replace(/\.$/, "").trim();

/** The section's paragraph tree: { intro, nodes: [{ id, des, title, text, children }] }. */
export function tree(sec, problems) {
  const root = { children: [] }, stack = [];
  let intro = [], cur = null;
  const path = [];
  for (const el of sec.els) {
    const { des, rest } = designators(el);
    if (!des.length) {
      const t = strip(el);
      if (!t) continue;
      if (cur) cur.text.push(t); else intro.push(t);
      continue;
    }
    // "(b)(1) <I>Standard: Documentation.</I> (i) Maintain …": designators, then a heading, then more of either.
    let ds = des, body = rest;
    const used = [];
    while (ds.length) {
      for (const d of ds) {
        used.push(d.v);
        const where = place(stack, d);
        if (!where) { problems.push(`${sec.n}: can't place (${d.v}) after ${path.map((p) => `(${p})`).join("")}`); return { intro, nodes: [] }; }
        stack.length = where.depth; path.length = where.depth;
        const parent = where.depth ? stack[where.depth - 1].node : root;
        path.push(d.v);
        const node = { id: `${sec.n}${path.map((p) => `(${p})`).join("")}`, title: "", text: [], children: [] };
        parent.children.push(node);
        stack.push({ type: where.type, v: d.v, node });
        cur = node;
      }
      // A leading italic heading is the title: "<I>Standard: Security management process.</I> Implement …".
      // Or a heading run into its first sub-paragraph with a dash: "<I>Implementation specifications (Required)</I>—(i) …".
      const h = /^\s*<I>([\s\S]*?)<\/I>\s*(&#x2014;|\u2014)?\s*/i.exec(body);
      ds = [];
      if (h && (/[.:]\s*$/.test(strip(h[1])) || (h[2] && LEAD.test(body.slice(h[0].length)))) && strip(h[1]).length <= 160) {
        cur.title = strip(h[1]).replace(/[.:]\s*$/, "");
        used.push(cur.title);
        body = body.slice(h[0].length);
        ({ des: ds, rest: body } = designators(body));
      }
    }
    const t = strip(body);
    if (t) cur.text.push(t);
    // Every letter and digit of the paragraph lands in a designator, a title or the text.
    const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "");
    if (an(strip(el)) !== an(used.join("") + t)) problems.push(`${sec.n}: text of ${cur.id} doesn't add up`);
  }
  return { intro, nodes: root.children };
}

/** CSV rows for one section: the section, then its paragraphs; a paragraph with sub-paragraphs is a heading. */
export function rowsFor(sec, t, parent, rows) {
  const kids = t.nodes;
  rows.push({ id: sec.n, parent, title: sectionTitle(sec), text: t.intro.join("\n"), type: kids.length ? "Domain" : "Requirement" });
  const walk = (n, p) => {
    rows.push({ id: n.id, parent: p, title: n.title, text: n.text.join("\n"), type: n.children.length ? "Domain" : "Requirement" });
    n.children.forEach((c) => walk(c, n.id));
  };
  kids.forEach((n) => walk(n, sec.n));
}

export const read = (file) => fs.readFileSync(file, "utf8");

// RAMP's profile import sheet, written as scripts/directive-text.mjs writes it.
export { csv } from "./directive-text.mjs";
