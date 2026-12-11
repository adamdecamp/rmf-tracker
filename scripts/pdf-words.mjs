// Words of a PDF with their positions, for the converters that read tables whose columns pdftotext -layout can't
// keep apart. Uses pdftotext -bbox (poppler), like scripts/directive-text.mjs uses pdftotext -layout.
//
// pdfWords(file) returns one entry per page, { page, width, height, lines }, where lines are the page's words grouped by
// baseline, top to bottom, each line's words left to right: { y, y2, words: [{ x, x2, y, y2, t }] } (PDF points from the
// top left). A superscript number (a footnote mark, or a footnote's own number) is kept in the line
// of the word it touches, with sup: true.
//
// tableRows(pages, opts) reads requirement tables: on each page, after a header line that holds opts.headerWord
// ("Req"), the header's words are merged into column headings, and each column's left edge is placed in the blank
// gutter before the first text that starts near its heading, found from the table's own words. A table runs to a "Table N"
// caption, a numbered section heading or the foot of the page; it goes on on a later page only under a repeated
// header. Footnotes at the foot of a page are left out, and so are their marks in
// the table (listed in rows.marks). A row starts at a line whose first column holds a requirement ID (opts.id) and runs to the next one; the
// lines before a page's first ID carry on the row before. Returns rows of { id, page, table, cells } (table: the number in the table's caption), cells holding each
// column's lines as { x, t } (x: where the line starts) under the column's name. opts.columns lists the headings as
// [name, pattern] (matched with the heading's spaces taken out: a heading may break inside a word): the ID's and the description's first, then any others a table may have, in any order.
// It stops on a word that crosses a gutter (the table's columns couldn't be told apart) or on first-column text that
// isn't an ID.
import { execFileSync } from "node:child_process";

const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

export function pdfWords(file) {
  const html = execFileSync("pdftotext", ["-bbox", file, "-"], { maxBuffer: 1 << 28 }).toString("utf8");
  return html.split("<page ").slice(1).map((pg, i) => {
    const width = +pg.match(/width="([\d.]+)"/)[1], height = +pg.match(/height="([\d.]+)"/)[1];
    const words = [...pg.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map((m) => ({ x: +m[1], y: +m[2], x2: +m[3], y2: +m[4], t: ent(m[5]) }));
    // Superscript numbers (a number raised 1.5 to 5 points over a word it touches) join that word's line, marked sup.
    for (const w of words) {
      if (!/^\d{1,2}$/.test(w.t)) continue;
      const by = words.find((p) => p !== w && !/^\d{1,2}$/.test(p.t) && (Math.abs(p.x2 - w.x) < 1.5 || (p.x >= w.x2 && p.x - w.x2 < 6)) && p.y2 - w.y2 >= 1.5 && p.y2 - w.y2 <= 5);
      if (by) { w.sup = true; w.on = by; }
    }
    const lines = [];
    for (const w of words.filter((w) => !w.sup).sort((a, b) => a.y2 - b.y2 || a.x - b.x)) {
      const l = lines.find((l) => Math.abs(l.y2 - w.y2) < 2.5);
      if (l) l.words.push(w); else lines.push({ y: w.y, y2: w.y2, words: [w] });
    }
    for (const w of words.filter((w) => w.sup)) lines.find((l) => l.words.includes(w.on)).words.push(w);
    for (const l of lines) l.words.sort((a, b) => a.x - b.x);
    return { page: i + 1, width, height, lines: lines.sort((a, b) => a.y2 - b.y2) };
  });
}

const text = (l) => l.words.map((w) => w.t).join(" ");

/** Header columns: the header lines' words, merged where they overlap or nearly touch (stacked or two-word headings). */
function headerColumns(lines) {
  const ws = lines.flatMap((l) => l.words).sort((a, b) => a.x - b.x);
  const cols = [];
  for (const w of ws) {
    const c = cols.at(-1);
    if (c && w.x <= c.x2 + 8) { c.x2 = Math.max(c.x2, w.x2); c.words.push(w); } else cols.push({ x: w.x, x2: w.x2, words: [w] });
  }
  for (const c of cols) c.label = [...c.words].sort((a, b) => a.y2 - b.y2 || a.x - b.x).map((w) => w.t).join(" ");
  return cols;
}

export function tableRows(pages, opts) {
  const { id, headerWord = "Req", columns, stop = () => false, footer = 50, skipLine = () => false, keepMarks = false, until } = opts;
  const rows = [], marks = [];
  // An ID, or one broken after a hyphen (PSK-KA- over 1; CM- over MP- over 1).
  const isId = (t) => id.test(t) || (/-$/.test(t) && (id.test(`${t}1`) || id.test(`${t}A-1`)));
  let cur = null, open = false, done = false, pageLines = [], table = null;
  for (const pg of pages) {
    let lines = pg.lines.filter((l) => l.y2 < pg.height - footer && !skipLine(text(l), pg.page));
    // Nothing from the line that matches opts.until on (an appendix that restates requirements).
    const end = until ? lines.findIndex((l) => until.test(text(l)) && !/\.{5}/.test(text(l))) : -1; // not the contents
    if (end >= 0) { lines = lines.slice(0, end); done = true; }
    // Footnotes at the foot of the page ("7 NSA-approved means: …") are left out, from the first one down.
    const fn = lines.findIndex((l) => l.y2 > pg.height / 2 && l.words.length > 2 && /^\d{1,2}$/.test(l.words[0].t) && l.words[0].x < 100
      && (l.words[0].sup || l.words[1].x - l.words[0].x2 < 12) && l.words.some((w) => /[a-z]/.test(w.t)) && !id.test(l.words[0].t));
    if (fn >= 0) lines = lines.slice(0, fn);
    pageLines = lines;
    // An ID set as two words (PSK-GD -3) is one.
    lines = lines.map((l) => (/^-\d+$/.test(l.words[1]?.t ?? "") && l.words[1].x - l.words[0].x2 < 6
      ? { ...l, words: [{ ...l.words[0], x2: l.words[1].x2, t: l.words[0].t + l.words[1].t }, ...l.words.slice(2)] } : l));
    for (let i = 0; i < lines.length; i++) {
      const hl = lines.findIndex((l, k) => k >= i && isHeaderLine(l));
      // The table's number, from the last "Table N." caption above its header (on this page or before).
      for (const l of lines.slice(i, hl < 0 ? undefined : hl)) { const m = /^Table (\d+)[.:]/.exec(text(l)); if (m) table = Number(m[1]); }
      if (hl < 0) break;
      // The header: lines within a line or so of the "Req #" line, above the first row.
      let a = hl, b = hl;
      while (a > i && lines[hl].y2 - lines[a - 1].y2 < 16 && !isId(lines[a - 1].words[0].t) && !isStop(lines[a - 1])) a--;
      while (b + 1 < lines.length && lines[b + 1].y2 - lines[hl].y2 < 16 && !isId(lines[b + 1].words[0].t)) b++;
      const cols = headerColumns(lines.slice(a, b + 1));
      // Each heading must be one of opts.columns ([name, pattern]); the first two are the ID and the description.
      for (const [k, c] of cols.entries()) {
        const m = columns.find(([, re], j) => (k < 2 ? j === k : j >= 2) && re.test(c.label.replace(/\s+/g, "")));
        if (!m) throw new Error(`Page ${pg.page}: column ${k + 1} is headed "${c.label}".`);
        c.name = m[0];
      }
      let e = b + 1;
      // Prose after the table starts left of the description column, where only IDs are.
      const prose = (l) => !isId(l.words[0].t) && !/^(?:\d+|[A-Z0-9]+-)$/.test(l.words[0].t) && l.words[0].x < cols[0].x2;
      while (e < lines.length && !isStop(lines[e], cols[0].x2 + 5) && !isHeaderLine(lines[e]) && !prose(lines[e])) e++;
      const body = lines.slice(b + 1, e);
      // Gutters: between each two headings, the first blank run 4 points wide or more (no body word over it) after which
      // text starts between the end of the left heading and the end of the right one (headings may be centred over their
      // text); where none does, the column is empty on this page and its gutter is the last blank run before the next
      // heading.
      // The ID column ends after its widest ID (the description's heading is centred, so its text starts well left of it).
      const ids = body.map((l) => l.words[0]).filter((w) => isId(w.t));
      const edges = [-Infinity, Math.max(cols[0].x2, ...ids.map((w) => w.x2)) + 1];
      for (let k = 2; k < cols.length; k++) {
        const lo = cols[k - 1].x, hi = cols[k + 1]?.x ?? pg.width;
        const spans = body.flatMap((l) => l.words).filter((w) => w.x2 > lo && w.x < hi).map((w) => [w.x, w.x2]).sort((p, q) => p[0] - q[0]);
        let best = null, empty = null, last = null, at = lo;
        for (const [x, x2] of [...spans, [hi, hi]]) {
          if (x > at) last = { at: (at + x) / 2 };
          if (!best && x - at >= 4 && x >= cols[k - 1].x2 && x <= cols[k].x2) best = { at: (at + x) / 2 };
          if (x > at && x === hi) empty = { at: (at + x) / 2 };
          at = Math.max(at, x2);
        }
        best ??= empty ?? last;
        if (!best) throw new Error(`Page ${pg.page}: no gutter before column "${cols[k].label}".`);
        edges.push(best.at);
      }
      edges.push(Infinity);
      if (!open) cur = null;
      for (const l of body) {
        const cells = cols.map(() => []);
        for (const w of l.words) {
          if (w.sup && !keepMarks) { marks.push({ page: pg.page, t: w.t, after: l.words[l.words.indexOf(w) - 1]?.t }); continue; }
          const k = edges.findIndex((x, j) => w.x >= x && w.x2 <= edges[j + 1]);
          if (k < 0) throw new Error(`Page ${pg.page}: "${w.t}" in "${text(l)}" crosses a column edge.`);
          cells[k].push(w);
        }
        const first = cells[0].map((w) => w.t).join(" ");
        // An ID broken after its last hyphen (PSK-KA- / 1) is joined.
        if (first && isId(first) && !(cur && /-$/.test(cur.id))) { cur = { id: first, page: pg.page, table, cells: {} }; rows.push(cur); }
        else if (cur && /-$/.test(cur.id) && /^(?:[A-Z0-9]+-|\d+)$/.test(first)) cur.id += first;
        else if (first) throw new Error(`Page ${pg.page}: "${first}" in the ID column isn't an ID (${text(l)}).`);
        else if (!cur) throw new Error(`Page ${pg.page}: "${text(l)}" comes before the table's first row.`);
        cells.forEach((c, k) => { if (k && c.length) (cur.cells[cols[k].name] ??= []).push({ x: c[0].x, t: c.map((w) => w.t).join(" ") }); });
      }
      open = e >= lines.length; // the table may go on on the next page, under a repeated header
      i = e - 1;
    }
    if (!lines.some(isHeaderLine)) open = false;
    if (done) break;
  }
  rows.marks = marks;
  return rows;

  function isHeaderLine(l) {
    if (isId(l.words[0].t)) return false;
    const k = l.words.findIndex((w) => w.t.replace(/\.?#?$/, "") === headerWord);
    if (l.words.length > 14 || k < 0) return false;
    if (/#$/.test(l.words[k].t) || l.words[k + 1]?.t === "#") return true;
    // "Req" over "#": a "#" just below it, and nothing but headings on the line.
    return l.words.every((w) => /^[A-Z#/]/.test(w.t)) && pageLines.some((m) => m.y2 > l.y2 && m.y2 - l.y2 < 16 && m.words.some((w) => w.t === "#" && Math.abs(w.x - l.words[k].x) < 20));
  }
  // A caption, or a heading at the margin (not a cell's line that happens to start "Appendix C").
  function isStop(l, idEnd = Infinity) {
    const t = text(l), margin = l.words[0].x < idEnd;
    return /^Table \d+[.:]/.test(t) || (margin && (/^\d+(\.\d+)+\.? +[A-Z]/.test(t) || /^\d+\.? +[A-Z]{2,}/.test(t) || /^Appendix [A-Z]/i.test(t))) || stop(t);
  }
}
