// Reads eCFR XML (the "full" export from https://www.ecfr.gov/api/versioner/v1/full/<date>/title-<n>.xml?part=<p>)
// into sections and their numbered paragraphs, for the converters that bundle a regulation as a framework profile.
//
// eCFR numbers paragraphs (a), (1), (i), (A), (1 in italics), (i in italics); a <P> can open with several at once,
// as in "(1)(i) Standard: …". Each designator is placed where it continues the numbering: a sibling of an open
// paragraph or the first child of the deepest one. Where both fit ("(i)" after "(h)(3)"), the reading that also places
// the rest of the <P> and the next paragraph wins, the child first.
// A paragraph with no designator continues the one before it, as do a table (one line per row, cells joined
// with " | ") and a footnote ("Note: …"). A leading italic heading ("Standard: Security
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

/** Where designator d can go, given the open paragraphs (stack of { type, v }): each { depth, type }, deepest first. */
export function places(stack, d) {
  const cands = [];
  stack.forEach((s, i) => { if (fits(TYPES[s.type], d) && after(TYPES[s.type], s.v) === d.v) cands.push({ depth: i, type: s.type }); });
  const childType = stack.length ? stack[stack.length - 1].type + 1 : null;
  if (stack.length === 0) TYPES.forEach((t, k) => { if (fits(t, d) && t.seq[0] === d.v) cands.push({ depth: 0, type: k }); });
  // A first child is normally one level down ((a) then (1)), but a level is sometimes skipped ((h) then (i)).
  else for (let k = childType; k < TYPES.length; k++) if (fits(TYPES[k], d) && TYPES[k].seq[0] === d.v) { cands.push({ depth: stack.length, type: k }); break; }
  return cands.sort((x, y) => y.depth - x.depth);
}

/** A paragraph's markup as designator runs and headings: "(b)(1) <I>Standard: Documentation.</I> (i) Maintain …". */
export function parseEl(el) {
  if (typeof el !== "string") return { parts: [], text: el.table ? el.table.join("\n") : `Note: ${el.note}` };
  const parts = [];
  let { des, rest: body } = designators(el);
  while (des.length) {
    parts.push({ des });
    des = [];
    // A leading italic heading is the title: "<I>Standard: Security management process.</I> Implement …".
    // Or a heading run into its first sub-paragraph with a dash: "<I>Implementation specifications (Required)</I>—(i) …".
    const h = /^\s*<I>([\s\S]*?)<\/I>\s*(&#x2014;|\u2014)?\s*/i.exec(body);
    if (h && (/[.:]\s*$/.test(strip(h[1])) || (h[2] && LEAD.test(body.slice(h[0].length)))) && strip(h[1]).length <= 160) {
      parts[parts.length - 1].title = strip(h[1]).replace(/[.:]\s*$/, "");
      body = body.slice(h[0].length);
      ({ des, rest: body } = designators(body));
    }
  }
  return { parts, text: strip(body) };
}

// Places a run of designators on the open paragraphs: where each goes ({ depth, type }), or null if one doesn't fit.
// The first may be read more than one way ("(i)" after "(h)(4)" is (i) or (4)(i)); the reading that also places the
// rest of the run and the next paragraph's first designator wins, the deeper one first.
function simulate(stack, ds, next) {
  const go = (st, k) => {
    if (k === ds.length) return !next || places(st, next).length ? [] : null;
    for (const w of places(st, ds[k])) {
      const r = go([...st.slice(0, w.depth), { type: w.type, v: ds[k].v }], k + 1);
      if (r) return [w, ...r];
    }
    return null;
  };
  return go(stack.map((x) => ({ type: x.type, v: x.v })), 0);
}

// ---- Sections ----
const SKIP = new Set(["CITA", "AUTH", "SOURCE", "SECAUTH", "EDNOTE", "EFFDNOT", "APPRO", "NOTE", "HEAD", "HD1", "HD3"]);

// Paragraphs in order; a table becomes one line per row, cells joined with " | "; a footnote is kept as text; an
// extract (a clause quoted in full, as DFARS prescribes them) is read through, its own heading (HD1) and "(End of
// clause)" (HD3) left out.
function elements(body, els, other) {
  const elRe = /<([A-Z0-9]+)(\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  let e;
  while ((e = elRe.exec(body))) {
    if (e[1] === "P" || e[1] === "FP") els.push(e[3]);
    else if (e[1] === "EXTRACT") elements(e[3], els, other);
    else if (e[1] === "DIV" && /<TABLE/.test(e[3])) {
      const cap = /<CAPTION>([\s\S]*?)<\/CAPTION>/.exec(e[3]);
      const lines = [cap ? strip(cap[1]) : "", ...[...e[3].matchAll(/<TR[^>]*>([\s\S]*?)<\/TR>/g)].map((r) => [...r[1].matchAll(/<T[HD][^>]*>([\s\S]*?)<\/T[HD]>/g)].map((c) => strip(c[1])).join(" | "))].filter((l) => l.replace(/[\s|]/g, ""));
      els.push({ table: lines });
    } else if (e[1] === "FTNT") els.push({ note: [...e[3].matchAll(/<P[^>]*>([\s\S]*?)<\/P>/g)].map((x) => strip(x[1])).join(" ") });
    else if (!SKIP.has(e[1])) other.add(e[1]);
  }
}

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
    elements(body, els, other);
    out.push({ n: m[1], head, subpart: sub, els, other: [...other] });
  }
  return out;
}

/** The section's heading without its number ("§ 164.308", "252.204-7012"): "Administrative safeguards". */
export const sectionTitle = (s) => s.head.replace(/^§*\s*[\d.]+(-\d+)?\s+/, "").replace(/\.$/, "").trim();

/** The section's paragraph tree: { intro, nodes: [{ id, title, text, children }] }. */
export function tree(sec, problems) {
  const root = { children: [] }, stack = [];
  const intro = [];
  let cur = null;
  const els = sec.els.map(parseEl);
  const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "");
  for (let i = 0; i < els.length; i++) {
    const { parts, text } = els[i];
    if (!parts.length) {
      if (!text) continue;
      if (cur) cur.text.push(text); else intro.push(text);
      continue;
    }
    const ds = parts.flatMap((p) => p.des);
    const nextEl = els.slice(i + 1).find((e) => e.parts.length);
    const placed = simulate(stack, ds, nextEl?.parts[0].des[0]) ?? simulate(stack, ds, null);
    if (!placed) { problems.push(`${sec.n}: can't place ${ds.map((d) => `(${d.v})`).join("")} after ${stack.map((x) => `(${x.v})`).join("")}`); return { intro, nodes: [] }; }
    let k = 0;
    for (const p of parts) {
      for (const d of p.des) {
        const { depth, type } = placed[k++];
        stack.length = depth;
        const parent = depth ? stack[depth - 1].node : root;
        const node = { id: `${sec.n}${[...stack.map((x) => x.v), d.v].map((v) => `(${v})`).join("")}`, title: "", text: [], children: [] };
        parent.children.push(node);
        stack.push({ type, v: d.v, node });
        cur = node;
      }
      if (p.title) cur.title = p.title;
    }
    if (text) cur.text.push(text);
    // Every letter and digit of the paragraph lands in a designator, a title or the text.
    const used = parts.map((p) => p.des.map((d) => d.v).join("") + (p.title ?? "")).join("");
    if (an(strip(sec.els[i])) !== an(used + text)) problems.push(`${sec.n}: text of ${cur.id} doesn't add up`);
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
