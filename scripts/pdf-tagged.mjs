// Text blocks from a tagged PDF (Word's "Save as PDF" or PDFMaker output: Flate streams, WinAnsi text), for the
// converters that read NIST publications from their PDFs. Needs nothing beyond Node.
//
// pdfBlocks(file) reads every page's content stream in order and returns one block per top-level marked-content
// sequence (P, LBody, H1 … H6, Span, Link, Reference …), with its page, its median font size and its lines. Page
// headers and footers are marked as artifacts and are left out. A superscript number (a footnote mark) is recorded
// in the block's marks, not its text. Footnote text comes out as small-size blocks where Word placed it in the
// stream; the converters drop blocks below the body size.
//
// joinLines(lines) joins a block's wrapped lines with spaces; a line that ends in a hyphen is joined without one and
// the hyphen kept (Word breaks lines only at real hyphens: third-party, non-compliant).
import fs from "node:fs";
import zlib from "node:zlib";

const WIN = { 0x82: "‚", 0x84: "„", 0x85: "…", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0xa0: " " };
const ESC = { n: "\n", r: "", t: "\t", b: "", f: "" };
const un = (x) => x.replace(/\\(\r?\n|[0-7]{1,3}|[\s\S])/g, (_, c) => (/^\r?\n$/.test(c) ? "" : /^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ESC[c] ?? c))
  .replace(/[\x80-\xff]/g, (ch) => WIN[ch.charCodeAt(0)] ?? ch);
export function pdfBlocks(file) {
  const buf = fs.readFileSync(file), s = buf.toString("latin1"), blocks = [];
  let page = 0;
  for (let i = 0; (i = s.indexOf("stream", i)) >= 0;) {
    let a = i + 6; if (s[a] === "\r") a++; if (s[a] === "\n") a++;
    const e = s.indexOf("endstream", a); if (e < 0) break; i = e + 9;
    let t; try { t = zlib.inflateSync(buf.subarray(a, e)).toString("latin1"); } catch { continue; }
    if (!/\bBT\b/.test(t)) continue;
    page++;
    const tok = /\[((?:[^\]\\]|\\[\s\S])*)\]\s*TJ|\(((?:[^()\\]|\\[\s\S])*)\)\s*(?:Tj|')|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]\b|T\*|\/([A-Za-z0-9]+)\s+([\d.]+)\s+Tf|\/([A-Za-z0-9]+)\s*<<[^>]*>>\s*BDC|\/([A-Za-z0-9]+)\s+BMC|\bEMC\b/g;
    let m, y = 0, lead = 12, scale = 12, fsz = 1, size = 12;
    const stack = []; let cur = null, lastY = null;
    const put = (str) => {
      if (stack.includes("Artifact") || !cur) return;
      const sz = Math.abs(scale * fsz);
      if (lastY !== null && Math.abs(y - lastY) > 1.5 && sz >= cur.size * 0.9) cur.lines.push("");
      if (sz < cur.size * 0.8 && /^\s*\d+\s*$/.test(str)) { cur.marks.push(str.trim()); return; } // a superscript footnote mark
      if (!cur.lines.length) cur.lines.push("");
      cur.lines[cur.lines.length - 1] += str; lastY = y;
      cur.sizes.push(sz);
    };
    while ((m = tok.exec(t))) {
      const w = m[0];
      if (m[13] !== undefined || m[14] !== undefined) {
        const tag = m[13] ?? m[14]; stack.push(tag);
        if (stack.length === 1 && tag !== "Artifact") { cur = { tag, page, lines: [], sizes: [], marks: [], size: Math.abs(scale * fsz) }; lastY = null; }
        continue;
      }
      if (w === "EMC") { stack.pop(); if (!stack.length && cur) { if (cur.lines.some((l) => l.trim())) blocks.push(cur); cur = null; } continue; }
      if (m[11] !== undefined) { fsz = Number(m[12]); if (cur && !cur.sizes.length) cur.size = Math.abs(scale * fsz); continue; }
      if (m[1] !== undefined) { let str = ""; for (const p of m[1].matchAll(/\(((?:[^()\\]|\\[\s\S])*)\)|(-?\d+\.?\d*)/g)) { if (p[1] !== undefined) str += un(p[1]); else if (Number(p[2]) < -250) str += " "; } put(str); }
      else if (m[2] !== undefined) put(un(m[2]));
      else if (m[3] !== undefined) { scale = Math.abs(Number(m[6])) || scale; y = Number(m[8]); if (cur && !cur.sizes.length) cur.size = Math.abs(scale * fsz); }
      else if (m[9] !== undefined) { y += Number(m[10]) * scale; if (w.endsWith("TD")) lead = -Number(m[10]) * scale; }
      else if (w === "T*") y -= lead;
    }
  }
  return blocks.map((b) => ({ tag: b.tag, page: b.page, size: Math.round(b.sizes.sort((x, z) => x - z)[b.sizes.length >> 1] ?? b.size), marks: b.marks,
    lines: b.lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean) }));
}

export const joinLines = (lines) => lines.reduce((s, l) => (!s ? l : /\S-$/.test(s) ? s + l : `${s} ${l}`), "");
