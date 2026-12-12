// Rebuilds the bundled DHS 4300A Sensitive Systems Handbook profile in data/profiles from DHS's PDF:
//   node scripts/convert-dhs-4300a-handbook.mjs <handbook.pdf> data/profiles
// The PDF is the "DHS 4300A Sensitive Systems Handbook", Version 12.0, November 15, 2015 (signed by the DHS CISO on
// 2016-01-08), file "4300A Sensitive-Systems-Handbook-v12_0-508Cs.pdf", 240 pages. Uses poppler: pdftohtml -xml for the
// text (it keeps bold, which marks the headings and the role names in the tables) and pdftocairo -svg for the ruling
// lines of the tables. The running header ("DHS 4300A SENSITIVE SYSTEMS HANDBOOK") and footer ("v12.0, November 15,
// 2015", page number) are left out.
//
// The profile is sections 1.0 to 7.0 as numbered, titled as printed. A section with numbered subsections is a heading
// holding the paragraphs before its first subsection; the others are requirements. Paragraphs are lines of their own;
// bullets are "• " lines and second-level "o" bullets "◦ " lines. A line that ends in a hyphen is joined to the next
// with the hyphen kept (the PDF has no automatic hyphenation: "high-" "level" is "high-level").
// Section 1.4 (Definitions) is kept as one requirement with its subsections in its text, as printed (number and term on
// a line of their own): the PDF's numbering there can't be used as IDs. It numbers 1.4.1 to 1.4.14 and then 1.4.1 to
// 1.4.10 again, and three of its headings are set on definition text ("1.4.2 Information that has been determined …").
//
// Tables:
// - The responsibilities tables (one framed column: a caption, then each role in bold and its responsibilities under it)
//   are kept as the caption, then one line per responsibility, "Role: responsibility". A table that goes on over a
//   page repeats its caption; the repeat is left out. Its first line there starts a new responsibility, except on the
//   pages in CONTINUED, where it finishes the one before.
// - The other tables (Tables 1 to 4 and 6 to 10, and the unnumbered password table in 5.1.1.1) are kept one row per
//   line, "Heading: cell; Heading: cell", the headings being the table's first row; a header row repeated on the next
//   page is left out, and a row that goes on over the page (SPLIT_ROWS) is joined back together. Their captions are
//   paragraphs where the PDF puts them. Lines in a cell are joined, except in the tables in LIST_CELLS, whose cells
//   list one item per line (kept as "item, item"), and bullets, kept as "• item".
// - The framed text box in 5.6.1 (types of malware) has no caption or roles; its paragraphs are kept as paragraphs.
// Left out: the cover, foreword and contents, the list of Attachments (published separately), the footnotes and
// their marks, the text drawn inside Figure 1 (the SELC diagram on page 53; its caption is kept) and the other figures
// (images), and Appendixes A (acronyms), B (glossary), C (references) and D (document change history).
// Checks: the section numbers run in order (each the next sibling, first child or next section up); the footnotes are
// 1 to 6 with a mark each; every table cell is inside its column; each table's rows have their first cell.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-dhs-4300a-handbook.mjs <handbook.pdf> <output folder>"); process.exit(1); }
const problems = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "4300a-hb-"));

// ---- Text: pdftohtml -xml at zoom 2, read back in points ----
execFileSync("pdftohtml", ["-xml", "-i", "-q", "-zoom", "2", pdf, path.join(tmp, "hb")]);
const xml = fs.readFileSync(path.join(tmp, "hb.xml"), "utf8");
const ent = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
const fonts = {};
const pages = xml.split("<page ").slice(1).map((pg) => {
  const n = +pg.match(/number="(\d+)"/)[1];
  for (const m of pg.matchAll(/<fontspec id="(\d+)" size="(-?\d+)" family="([^"]*)"/g)) fonts[m[1]] = { size: +m[2] / 2, family: m[3] };
  const frags = [];
  for (const m of pg.matchAll(/<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">(.*?)<\/text>/g)) {
    const t = ent(m[6].replace(/<[^>]+>/g, "")).replace(//g, "•");
    if (!t.trim()) continue;
    const f = { y: +m[1] / 2, x: +m[2] / 2, w: +m[3] / 2, h: +m[4] / 2, size: fonts[m[5]].size, bold: /<b>/.test(m[6]), t };
    f.x2 = f.x + f.w; f.bot = f.y + f.h;
    // The PDF draws some words twice in the same place (simulated bold); keep one.
    if (frags.some((g) => g.t === f.t && Math.abs(g.x - f.x) < 1 && Math.abs(g.y - f.y) < 1)) continue;
    frags.push(f);
  }
  return { n, frags };
});
if (pages.length !== 240) { console.error(`Expected the 240-page v12.0 PDF; this one has ${pages.length} pages.`); process.exit(1); }
const cover = pages[0].frags.map((f) => f.t).join(" ");
if (!/Version 12\.0/.test(cover) || !/November 15, 2015/.test(cover)) { console.error("This doesn't look like the DHS 4300A Sensitive Systems Handbook v12.0."); process.exit(1); }

// ---- Ruling lines (pdftocairo -svg): black filled rectangles, thin ones ----
function rules(n) {
  const f = path.join(tmp, `p${n}.svg`);
  execFileSync("pdftocairo", ["-svg", "-f", String(n), "-l", String(n), pdf, f]);
  const svg = fs.readFileSync(f, "utf8");
  const H = [], V = [];
  for (const m of svg.slice(svg.indexOf("</defs>")).matchAll(/<path fill-rule="nonzero" fill="rgb\(0%, 0%, 0%\)" fill-opacity="1" d="([^"]+)"/g)) {
    const nums = m[1].match(/-?[\d.]+/g).map(Number), xs = nums.filter((_, k) => k % 2 === 0), ys = nums.filter((_, k) => k % 2 === 1);
    const x = Math.min(...xs), x2 = Math.max(...xs), y = Math.min(...ys), y2 = Math.max(...ys);
    if (y2 - y < 2 && x2 - x > 5) H.push({ y, x, x2 });
    else if (x2 - x < 2 && y2 - y > 3) V.push({ x, y, y2 });
  }
  return { H, V };
}

// ---- Lines: fragments sharing a bottom edge (a bullet glyph sits higher, but ends level with its text) ----
function toLines(frags) {
  const ls = [];
  for (const f of [...frags].sort((a, b) => a.bot - b.bot || a.x - b.x)) {
    const l = ls.find((l) => Math.abs(l.bot - f.bot) < 2.5);
    if (l) l.frags.push(f); else ls.push({ bot: f.bot, frags: [f] });
  }
  for (const l of ls) {
    l.frags.sort((a, b) => a.x - b.x);
    let t = "";
    for (const [k, f] of l.frags.entries()) {
      const p = l.frags[k - 1];
      t += p && !/\s$/.test(t) && !/^\s/.test(f.t) && f.x - p.x2 > 1.5 ? " " + f.t : f.t;
    }
    const words = l.frags.filter((f) => f.t.trim());
    Object.assign(l, {
      // (y from the text, not a bullet or dash glyph, which can sit higher)
      y: Math.min(...(words.filter((f) => !/^[•−]$/.test(f.t.trim())).length ? words.filter((f) => !/^[•−]$/.test(f.t.trim())) : words).map((f) => f.y)), x: words[0].x, x2: Math.max(...words.map((f) => f.x2)),
      size: Math.max(...words.map((f) => f.size)), bold: words.every((f) => f.bold), boldStart: words[0].bold,
      t: t.replace(/\s+/g, " ").trim(),
    });
    // Bullets: "•" (or a Wingdings bullet) before the text; a second-level bullet is a lone "o".
    if (/^•\s*/.test(l.t)) { l.bullet = "• "; l.t = "• " + l.t.replace(/^•\s*/, ""); l.textX = words[1]?.x ?? l.x; }
    else if (words[0].t.trim() === "o" && words.length > 1) { l.bullet = "◦ "; l.t = "◦ " + l.t.replace(/^o\s+/, ""); l.textX = words[1].x; }
  }
  return ls.sort((a, b) => a.y - b.y);
}

// ---- Pages of the body: from "1.0 INTRODUCTION" (page 13) to "APPENDIX A" ----
const footnotes = [], marks = [];
let figureWords = 0;
const twoColumnPages = [];
let ordinals = 0;
const flow = []; // { page, kind: "line" | "table", ... } in reading order
let started = false, ended = false;
for (const p of pages) {
  if (ended) break;
  let frags = p.frags.filter((f) => f.y > 52 && f.y < 735); // running header (y ≈ 44) and footer (y ≈ 748)
  if (!started) {
    if (!frags.some((f) => f.bold && /^1\.0$/.test(f.t.trim())) || p.n < 13) continue;
    started = true;
  }
  const { H, V } = rules(p.n);
  // Footnotes: under a short rule near the foot of the page; their marks are small numbers in the text.
  // (a 144-point rule at the left margin, below every table on the page)
  const sep = H.find((h) => Math.abs(h.x - 72) < 2 && Math.abs(h.x2 - h.x - 144) < 3 && h.y > 500 && !V.some((v) => v.y2 > h.y - 2));
  if (sep) {
    const fn = toLines(frags.filter((f) => f.y > sep.y));
    // A footnote's number sits a little above its first line.
    for (const l of fn) {
      // (a number at the very start of the line's first piece: " 5 U.S.C." is text going on after the number)
      const m = /^\d(\s|$)/.test(l.frags[0].t) && /^(\d)(?:\s+(.*))?$/.exec(l.t);
      if (m) footnotes.push({ n: +m[1], page: p.n, t: m[2] ?? "" }); else if (footnotes.length) footnotes.at(-1).t = (footnotes.at(-1).t + " " + l.t).trim();
      else problems.push(`Page ${p.n}: footnote text without a number: ${l.t}`);
    }
    frags = frags.filter((f) => f.y < sep.y);
  }
  // Ordinal suffixes set raised ("18th"): joined to the number they follow.
  frags = frags.filter((f) => {
    if (!(f.size <= 9 && /^(st|nd|rd|th)$/.test(f.t.trim()))) return true;
    const base = frags.find((g) => g !== f && g.size > f.size && Math.abs(g.x2 - f.x) < 2 && g.y - f.y > -1 && g.y - f.y < 8 && /\d$/.test(g.t));
    if (!base) return true;
    base.t += f.t.trim(); base.x2 = f.x2; ordinals++;
    return false;
  });
  frags = frags.filter((f) => { if (f.size <= 9 && /^\d$/.test(f.t.trim())) { marks.push({ n: +f.t.trim(), page: p.n }); return false; } return true; });
  // Figure 1 (page 53) is drawn as text: everything above its caption.
  if (p.n === 53) {
    const cap = frags.find((f) => /^Figure 1/.test(f.t));
    const fig = frags.filter((f) => f.y < cap.y);
    figureWords = fig.reduce((s, f) => s + f.t.trim().split(/\s+/).length, 0);
    frags = frags.filter((f) => f.y >= cap.y);
  }
  // Tables: vertical rules that overlap top to bottom make one table.
  const groups = [];
  for (const v of [...V].sort((a, b) => a.y - b.y)) {
    const g = groups.find((g) => v.y <= g.y2 + 3.5 && v.y2 >= g.y - 3.5); // (a double rule between rows leaves a short gap)
    if (g) { g.vs.push(v); g.y = Math.min(g.y, v.y); g.y2 = Math.max(g.y2, v.y2); } else groups.push({ vs: [v], y: v.y, y2: v.y2 });
  }
  const tables = groups.map((g) => {
    const x = Math.min(...g.vs.map((v) => v.x)), x2 = Math.max(...g.vs.map((v) => v.x));
    const inner = [...new Set(g.vs.map((v) => v.x).filter((vx) => vx - x > 3 && x2 - vx > 3).map((vx) => Math.round(vx)))].sort((a, b) => a - b)
      .filter((vx, k, a) => k === 0 || vx - a[k - 1] > 3);
    const hs = H.filter((h) => h.y >= g.y - 2 && h.y <= g.y2 + 2 && h.x < x2 && h.x2 > x);
    return { page: p.n, x, x2, y: g.y, y2: g.y2, inner, hs, frags: [] };
  });
  const body = [];
  for (const f of frags) {
    const cx = f.x + Math.min(f.w, 20) / 2, cy = f.y + f.h / 2;
    const t = tables.find((t) => cx > t.x && cx < t.x2 && cy > t.y && cy < t.y2);
    (t ? t.frags : body).push(f);
  }
  let lines = toLines(body);
  // A list set in two columns (page 18, the examples of PII): the left column's items, then the right column's.
  const two = lines.filter((l) => l.frags.some((f) => f.t.trim() === "•" && f.x > 250));
  if (two.length) {
    twoColumnPages.push(p.n);
    const split = Math.min(...two.flatMap((l) => l.frags.filter((f) => f.t.trim() === "•" && f.x > 250).map((f) => f.x))) - 2;
    const a = lines.indexOf(two[0]);
    let b = lines.indexOf(two.at(-1));
    while (lines[b + 1] && lines[b + 1].y - lines[b].y < lines[b].size * 1.4 && (lines[b + 1].bullet || lines[b + 1].x > lines[a].x + 5)) b++;
    const block = lines.slice(a, b + 1).flatMap((l) => l.frags);
    const left = toLines(block.filter((f) => f.x < split)), right = toLines(block.filter((f) => f.x >= split));
    const y0 = left.at(-1).y;
    right.forEach((l, k) => { l.y = y0 + (k + 1) * 0.01; });
    lines = [...lines.slice(0, a), ...left, ...right, ...lines.slice(b + 1)];
  }
  const end = lines.findIndex((l) => l.bold && /^APPENDIX A\b/.test(l.t));
  if (end >= 0) { lines.length = end; ended = true; }
  const items = [...lines.map((l) => ({ page: p.n, kind: "line", y: l.y, l })),
    ...tables.filter((t) => t.frags.length && (!ended || t.y < (lines.at(-1)?.y ?? 0))).map((t) => ({ page: p.n, kind: "table", y: t.y, t }))];
  flow.push(...items.sort((a, b) => a.y - b.y));
}
fs.rmSync(tmp, { recursive: true, force: true });

// ---- Footnotes and marks ----
const fnNums = footnotes.map((f) => f.n).join();
if (fnNums !== "1,2,3,4,5,6") problems.push(`footnotes ${fnNums}`);
if (marks.map((m) => m.n).join() !== fnNums) problems.push(`footnote marks ${marks.map((m) => `${m.n}@${m.page}`).join(", ")}`);
if (twoColumnPages.join() !== "18") problems.push(`two-column lists on pages ${twoColumnPages.join(", ")}`);
if (ordinals !== 4) problems.push(`${ordinals} raised ordinals`);
if (figureWords < 50) problems.push(`Figure 1: only ${figureWords} words left out`);

// ---- Tables to paragraphs ----
// Responsibilities tables whose first line on the next page starts a new responsibility (elsewhere it finishes the
// responsibility before it).
const NEW_AT_PAGE = new Set([47, 58, 64, 102, 114, 121, 125, 142, 184, 186, 191]);
// Tables whose first row on the page goes on from the last row on the page before (page: the page it goes on to).
const SPLIT_ROWS = new Set([87]);
// Tables whose cells list one item per line (page of the table).
const LIST_CELLS = new Set();
// A role the PDF sets without bold, once (page, role).
const PLAIN_ROLES = [[141, "Component CISOs/ISSMs"]];
const usedPlainRoles = new Set();
let lastBox = null, lastGrid = null;
const usedNewAtPage = new Set(), usedSplit = new Set();
function boxTable(t, prev) {
  const ls = toLines(t.frags);
  if (!ls.some((l) => l.bold)) return { paras: null, lines: ls }; // a framed text box, not a table
  for (const l of ls) if (PLAIN_ROLES.some(([pg, r]) => pg === t.page && l.t === r)) { l.bold = true; usedPlainRoles.add(`${t.page} ${l.t}`); }
  // The caption: the bold lines set centered at the top (one or two).
  let k = 0, caption = null;
  while (k < ls.length && ls[k].bold && ls[k].x > t.x + 40) { caption = caption ? `${caption} ${ls[k].t}` : ls[k].t; k++; }
  const out = [];
  const cont = prev && prev.page === t.page - 1 && caption === prev.caption;
  if (caption && !cont) out.push({ t: caption });
  let role = cont ? prev.role : null, cur = cont && !NEW_AT_PAGE.has(t.page) ? prev.last : null, prevL = null;
  if (cont && NEW_AT_PAGE.has(t.page)) usedNewAtPage.add(t.page);
  for (; k < ls.length; k++) {
    const l = ls[k];
    if (l.bold) {
      if (prevL?.bold && l.y - prevL.y < l.size * 1.4) role += " " + l.t; else { role = l.t; cur = null; }
      prevL = l; continue;
    }
    if (!role) { problems.push(`Page ${t.page}: table text before a role: ${l.t}`); continue; }
    // A sub-item ("−" or "•") stays in its responsibility.
    if (cur && (/^[−•]/.test(l.t) || (prevL && !prevL.bold && l.y - prevL.y < l.size * 1.4) || (!prevL && cur))) cur.t = join(cur.t, l.t);
    else { cur = { role, t: l.t }; out.push(cur); }
    prevL = l;
  }
  for (const o of out) if (o.role) o.t = `${o.role}: ${o.t}`;
  return { paras: out, state: { page: t.page, caption: cont ? prev.caption : caption, role, last: out.filter((o) => o.role).at(-1) ?? (cont ? prev.last : null) } };
}
function gridTable(t, prev) {
  const edges = [t.x, ...t.inner, t.x2];
  // Row rules: rule segments at one height that together run the table's width (drawn cell by cell); the table's
  // top and bottom (where its vertical rules end) bound the first and last rows.
  const byY = new Map();
  for (const h of t.hs) { const y = Math.round(h.y * 2) / 2; const k = [...byY.keys()].find((v) => Math.abs(v - y) < 1) ?? y; byY.set(k, [...(byY.get(k) ?? []), h]); }
  const spans = (segs) => { let reach = t.x + 3; for (const h of [...segs].sort((a, b) => a.x - b.x)) { if (h.x > reach + 3) return false; /* the bit of rule crossing a column rule can be too short to read */ reach = Math.max(reach, h.x2); } return reach >= t.x2 - 3; };
  const full = [t.y, ...[...byY].filter(([, segs]) => spans(segs)).map(([y]) => y), t.y2].sort((a, b) => a - b).filter((y, k, a) => k === 0 || y - a[k - 1] > 3);
  if (full.length < 2) { problems.push(`Page ${t.page}: table without row rules`); return {}; }
  const rows = [];
  for (let r = 0; r < full.length - 1; r++) {
    const fr = t.frags.filter((f) => f.y + f.h / 2 > full[r] && f.y + f.h / 2 < full[r + 1]);
    if (!fr.length) continue;
    const cells = edges.slice(0, -1).map((e, c) => {
      const cf = fr.filter((f) => f.x >= e - 1 && f.x < edges[c + 1]);
      for (const f of cf) if (f.x2 > edges[c + 1] + 1.5) problems.push(`Page ${t.page}: "${f.t}" crosses a column rule`);
      const ls = toLines(cf);
      // Partial rules inside the cell split it into items.
      const subs = t.hs.filter((h) => h.y > full[r] + 3 && h.y < full[r + 1] - 3 && h.x < edges[c + 1] - 3 && h.x2 > e + 3).map((h) => h.y);
      const paras = [];
      let prevL = null;
      for (const l of ls) {
        const split = prevL && subs.some((y) => y > prevL.y && y < l.y);
        if (!prevL || l.bullet || split || LIST_CELLS.has(t.page)) paras.push(l.t); else paras[paras.length - 1] = join(paras.at(-1), l.t);
        prevL = l;
      }
      return paras;
    });
    rows.push(cells);
  }
  let head = rows[0].map((c) => c.join(" "));
  const cont = prev && prev.page === t.page - 1 && head.join("|") === prev.head.join("|");
  if (cont) head = prev.head;
  const data = rows.slice(1);
  const lines = [];
  const fmt = (cells) => cells.map((c, k) => (c.length ? `${head[k]}: ${LIST_CELLS.has(t.page) ? c.join(", ") : c.join(" ")}` : null)).filter(Boolean).join("; ");
  let rest = data;
  if (cont && SPLIT_ROWS.has(t.page)) {
    usedSplit.add(t.page);
    const last = prev.rows.at(-1);
    rest[0].forEach((c, k) => { if (c.length) last[k] = last[k].length ? [join(last[k].join(" "), c.join(" "))] : c; });
    prev.out.at(-1).t = fmt(last);
    rest = rest.slice(1);
  }
  for (const cells of rest) {
    if (!cells[0].length) problems.push(`Page ${t.page}: a row without its first cell: ${cells.flat().join(" ").slice(0, 60)}`);
    lines.push({ t: fmt(cells) });
  }
  return { paras: lines, state: { page: t.page, head, rows: cont ? [...prev.rows, ...rest] : rest, out: lines.length ? lines : prev?.out ?? [] } };
}
// Join wrapped lines: a line that ends in a hyphen goes on without a space (the hyphen kept).
function join(a, b) { return /\S-$/.test(a) ? a + b : `${a} ${b}`; }

// ---- Sections and paragraphs ----
const HEAD = /^(\d+\.\d+(?:\.\d+)*)\s+(\S.*)$/;
const secs = [];
let sec = null, para = null, prevLine = null, inDefs = false;
const addPara = (t) => { if (!sec) { problems.push(`Text before the first section: ${t.slice(0, 60)}`); return null; } const p = { t }; sec.paras.push(p); return p; };
for (let i = 0; i < flow.length; i++) {
  const it = flow[i];
  if (it.kind === "table") {
    const t = it.t;
    if (t.inner.length === 0) {
      const r = boxTable(t, lastBox);
      if (r.paras === null) { // framed text: its lines go into the flow
        flow.splice(i + 1, 0, ...r.lines.map((l) => ({ page: t.page, kind: "line", y: l.y, l, boxed: true })));
        continue;
      }
      lastBox = r.state;
      for (const p of r.paras) sec.paras.push(p); // objects: a responsibility finished on the next page is extended in place
    } else {
      const r = gridTable(t, lastGrid);
      if (r.state) lastGrid = r.state;
      for (const p of r.paras ?? []) sec.paras.push(p); // objects: a row split over the page is rewritten in place
    }
    para = null; prevLine = null;
    continue;
  }
  const l = it.l;
  const h = l.bold && l.x < 78 && HEAD.exec(l.t);
  if (h && !(inDefs && h[1].startsWith("1.4."))) {
    let title = h[2];
    while (flow[i + 1]?.kind === "line" && flow[i + 1].page === it.page && flow[i + 1].l.bold && flow[i + 1].l.y - l.y < 25 && !HEAD.test(flow[i + 1].l.t) && Math.abs(flow[i + 1].l.x - l.frags.find((f) => f.t.trim() && !/^\d/.test(f.t.trim()))?.x) < 4) {
      title += " " + flow[++i].l.t;
    }
    sec = { id: h[1], title: title.replace(/\s+/g, " "), paras: [] };
    secs.push(sec);
    inDefs = sec.id === "1.4";
    para = null; prevLine = null;
    continue;
  }
  const top = l.bold && l.x < 78 && /^(\d)\.0\s+(\S.*)$/.exec(l.t);
  if (top) {
    sec = { id: `${top[1]}.0`, title: top[2], paras: [] };
    secs.push(sec); inDefs = false; para = null; prevLine = null;
    continue;
  }
  // A new paragraph: a bullet; a heading kept in the text (1.4); a gap; text at the margin after a bullet; or, after a
  // page break, when the paragraph before had finished its sentence.
  // (a lettered or numbered item, "a." "1." "(1)", at the start of a line starts a paragraph too)
  const item = /^(?:[a-z]\.|\d{1,2}\.|\([a-z0-9]{1,3}\)|\([A-Z]\))\s/.test(l.t) && !(para && /\S-$/.test(para.t));
  let fresh = !para || l.bullet || item || (inDefs && HEAD.test(l.t) && l.bold);
  // (text back at the margin after a bullet ends it, unless it carries on a sentence with a lowercase word)
  const outdent = () => para.bullet && l.x < para.textX - 4 && !(/^[a-z]/.test(l.t) && !/[.:;?!][”")]*$/.test(para.t));
  if (!fresh && prevLine) {
    if (para.head && l.bold && l.x > 100) fresh = false; // heading type carried on into a definition (1.4)
    else if (para.allBold && para.t.length < 60 && !l.bold) fresh = true; // a short bold heading line ("4. Audience")
    else if (it.page !== prevLine.page) fresh = /[.:?!][”")]*$/.test(para.t) || outdent();
    // (a gap inside a sentence, before a lowercase word, isn't a paragraph break)
    else if (l.y - prevLine.l.y > l.size * 1.4) fresh = !(/^[a-z]/.test(l.t) && !/[.:;?!][”")]*$/.test(para.t));
    else if (outdent()) fresh = true;
    else if (para.head) fresh = true;
  }
  if (fresh) {
    para = addPara(l.t);
    if (para) { para.allBold = l.bold; para.bullet = l.bullet; para.textX = l.textX; para.head = inDefs && l.bold && HEAD.test(l.t); }
  } else { para.t = join(para.t, l.t); para.allBold &&= l.bold; }
  prevLine = { page: it.page, l };
}

// ---- Section numbering ----
const ids = secs.map((s) => s.id);
for (let k = 1; k < ids.length; k++) {
  const a = ids[k - 1].replace(/\.0$/, "").split(".").map(Number), b = ids[k].replace(/\.0$/, "").split(".").map(Number);
  const ok = (b.length === a.length + 1 && b.at(-1) === 1 && a.every((v, j) => v === b[j]))
    || (b.length <= a.length && b.at(-1) === a[b.length - 1] + 1 && b.slice(0, -1).every((v, j) => v === a[j]));
  if (!ok) problems.push(`Section ${ids[k]} after ${ids[k - 1]}`);
}
if (new Set(ids).size !== ids.length) problems.push("duplicate section numbers");
const parentOf = (id) => (/^\d+\.0$/.test(id) ? "" : /^\d+\.\d+$/.test(id) ? id.replace(/\.\d+$/, ".0") : id.replace(/\.\d+$/, ""));
const hasKids = new Set(ids.map(parentOf).filter(Boolean));
for (const id of ids) if (parentOf(id) && !ids.includes(parentOf(id))) problems.push(`${id}: no parent ${parentOf(id)}`);
if (usedNewAtPage.size !== NEW_AT_PAGE.size) problems.push(`NEW_AT_PAGE pages used: ${[...usedNewAtPage].join(", ")}`);
if (usedPlainRoles.size !== PLAIN_ROLES.length) problems.push(`PLAIN_ROLES used: ${[...usedPlainRoles].join(", ")}`);
if (usedSplit.size !== SPLIT_ROWS.size) problems.push(`SPLIT_ROWS pages used: ${[...usedSplit].join(", ")}`);

const rows = secs.map((s) => ({
  id: s.id, parent: parentOf(s.id), title: s.title, text: s.paras.map((p) => p.t).join("\n"),
  type: hasKids.has(s.id) ? "Domain" : "Requirement",
}));
for (const r of rows) if (r.type === "Requirement" && !r.text) problems.push(`${r.id}: no text`);
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, rows.map((r) => `## ${r.id} ${r.title} [${r.type}]\n${r.text}`).join("\n\n"));
fs.mkdirSync(out, { recursive: true });
const file = path.join(out, "dhs-4300a-handbook-v12.0.csv");
fs.writeFileSync(file, csv(rows));
console.log(`${file}: ${rows.length} sections (${rows.filter((r) => r.type === "Requirement").length} requirements), ${footnotes.length} footnotes left out, ${figureWords} words of Figure 1 left out`);
if (problems.length) { console.log("Check:"); for (const p of problems) console.log("  " + p); process.exit(1); }
