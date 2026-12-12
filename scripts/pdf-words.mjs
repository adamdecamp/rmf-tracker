// Words of a PDF with their positions, for the converters that read tables whose columns pdftotext -layout can't
// keep apart. Uses pdftotext -bbox (poppler), like scripts/directive-text.mjs uses pdftotext -layout.
//
// pdfWords(file) returns one entry per page, { page, width, height, lines }, where lines are the page's words grouped by
// baseline, top to bottom, each line's words left to right: { y, y2, words: [{ x, x2, y, y2, t }] } (PDF points from the
// top left).
//
// tableRows(pages, opts) reads requirement tables: on each page, after a header line that holds opts.headerWord
// ("Req"), the header's words are merged into column headings, and each column's left edge is placed in the blank
// gutter between its heading and the column before, found from the table's own words. A table runs to a "Table N"
// caption, a numbered section heading or the foot of the page; it goes on on a later page only under a repeated
// header. A row starts at a line whose first column holds a requirement ID (opts.id) and runs to the next one; the
// lines before a page's first ID carry on the row before. Returns rows of { id, page, cells }, cells holding each
// column's lines as { x, t } (x: where the line starts) under the column's name. opts.columns lists the headings as
// [name, pattern]: the ID's and the description's first, then any others a table may have, in any order.
// It stops on a word that crosses a gutter (the table's columns couldn't be told apart) or on first-column text that
// isn't an ID.
import { execFileSync } from "node:child_process";

const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

export function pdfWords(file) {
  const html = execFileSync("pdftotext", ["-bbox", file, "-"], { maxBuffer: 1 << 28 }).toString("utf8");
  return html.split("<page ").slice(1).map((pg, i) => {
    const width = +pg.match(/width="([\d.]+)"/)[1], height = +pg.match(/height="([\d.]+)"/)[1];
    const words = [...pg.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map((m) => ({ x: +m[1], y: +m[2], x2: +m[3], y2: +m[4], t: ent(m[5]) }));
    const lines = [];
    for (const w of words.sort((a, b) => a.y2 - b.y2 || a.x - b.x)) {
      const l = lines.find((l) => Math.abs(l.y2 - w.y2) < 2.5);
      if (l) l.words.push(w); else lines.push({ y: w.y, y2: w.y2, words: [w] });
    }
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
  const { id, headerWord = "Req", columns, stop = () => false, footer = 50, skipLine = () => false } = opts;
  const rows = [];
  let cur = null, open = false;
  for (const pg of pages) {
    const lines = pg.lines.filter((l) => l.y2 < pg.height - footer && !skipLine(text(l), pg.page));
    for (let i = 0; i < lines.length; i++) {
      const hl = lines.findIndex((l, k) => k >= i && isHeaderLine(l));
      if (hl < 0) break;
      // The header: lines within a line or so of the "Req #" line, above the first row.
      let a = hl, b = hl;
      while (a > i && lines[hl].y2 - lines[a - 1].y2 < 16 && !id.test(lines[a - 1].words[0].t) && !isStop(lines[a - 1])) a--;
      while (b + 1 < lines.length && lines[b + 1].y2 - lines[hl].y2 < 16 && !id.test(lines[b + 1].words[0].t)) b++;
      const cols = headerColumns(lines.slice(a, b + 1));
      // Each heading must be one of opts.columns ([name, pattern]); the first two are the ID and the description.
      for (const [k, c] of cols.entries()) {
        const m = columns.find(([, re], j) => (k < 2 ? j === k : j >= 2) && re.test(c.label));
        if (!m) throw new Error(`Page ${pg.page}: column ${k + 1} is headed "${c.label}".`);
        c.name = m[0];
      }
      let e = b + 1;
      // Prose after the table starts left of the description column, where only IDs are.
      const prose = (l) => !id.test(l.words[0].t) && l.words[0].x < cols[0].x2;
      while (e < lines.length && !isStop(lines[e]) && !isHeaderLine(lines[e]) && !prose(lines[e])) e++;
      const body = lines.slice(b + 1, e);
      // Gutters: between each two headings, the last blank run (no body word over it) that starts before the right
      // heading does (a column's text starts at or left of its heading, which may be centred).
      // The ID column ends after its widest ID (the description's heading is centred, so its text starts well left of it).
      const ids = body.map((l) => l.words[0]).filter((w) => id.test(w.t));
      const edges = [-Infinity, Math.max(cols[0].x2, ...ids.map((w) => w.x2)) + 1];
      for (let k = 2; k < cols.length; k++) {
        const lo = Math.floor(cols[k - 1].x), hi = Math.ceil(cols[k].x2);
        const covered = new Uint8Array(hi - lo + 1);
        for (const w of body.flatMap((l) => l.words)) for (let x = Math.max(lo, Math.floor(w.x)); x <= Math.min(hi, Math.ceil(w.x2)); x++) covered[x - lo] = 1;
        let best = null;
        for (let x = 0; x <= hi - lo;) {
          if (covered[x]) { x++; continue; }
          let y = x; while (y + 1 <= hi - lo && !covered[y + 1]) y++;
          const s = lo + x, t = lo + y;
          if (s < cols[k].x) best = { d: Math.max(0, cols[k].x - t), at: (s + t) / 2 };
          x = y + 1;
        }
        if (!best || best.d > 40) throw new Error(`Page ${pg.page}: no gutter before column "${cols[k].label}".`);
        edges.push(best.at);
      }
      edges.push(Infinity);
      if (!open) cur = null;
      for (const l of body) {
        const cells = cols.map(() => []);
        for (const w of l.words) {
          const k = edges.findIndex((x, j) => w.x >= x && w.x2 <= edges[j + 1]);
          if (k < 0) throw new Error(`Page ${pg.page}: "${w.t}" in "${text(l)}" crosses a column edge.`);
          cells[k].push(w);
        }
        const first = cells[0].map((w) => w.t).join(" ");
        if (first && id.test(first)) { cur = { id: first, page: pg.page, cells: {} }; rows.push(cur); }
        else if (first) throw new Error(`Page ${pg.page}: "${first}" in the ID column isn't an ID (${text(l)}).`);
        else if (!cur) throw new Error(`Page ${pg.page}: "${text(l)}" comes before the table's first row.`);
        cells.forEach((c, k) => { if (k && c.length) (cur.cells[cols[k].name] ??= []).push({ x: c[0].x, t: c.map((w) => w.t).join(" ") }); });
      }
      open = e >= lines.length; // the table may go on on the next page, under a repeated header
      i = e - 1;
    }
    if (!lines.some(isHeaderLine)) open = false;
  }
  return rows;

  function isHeaderLine(l) {
    const k = l.words.findIndex((w) => w.t.replace(/\.?#?$/, "") === headerWord);
    return l.words.length <= 14 && k >= 0 && (/#$/.test(l.words[k].t) || l.words[k + 1]?.t === "#");
  }
  function isStop(l) {
    const t = text(l);
    return /^Table \d+[.:]/.test(t) || /^\d+(\.\d+)+\.? +[A-Z]/.test(t) || /^\d+\.? +[A-Z]{2,}/.test(t) || /^Appendix [A-Z]/i.test(t) || stop(t);
  }
}
