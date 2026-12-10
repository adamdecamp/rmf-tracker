// Text blocks from a tagged PDF (Word's "Save as PDF" or PDFMaker output: Flate streams, WinAnsi text), for the
// converters that read NIST publications from their PDFs. Needs nothing beyond Node.
//
// pdfBlocks(file) reads every page's content stream in order and returns one block per top-level marked-content
// sequence (P, LBody, H1 … H6, Span, Link, Reference …), with its page, its median font size and its lines.
// - Page headers and footers are marked as artifacts and are left out.
// - A superscript number (a footnote mark) is recorded in the block's marks, not its text. Footnote text comes out as
//   small-size blocks where Word placed it in the stream; the converters drop blocks below the body size.
// - A TJ array's strings are read whole, so a "]" in the text ([9]) doesn't end the array, and a property list may
//   hold hex strings (/ActualText <FEFF…>).
// - Hex strings are glyph codes of a composite (Type0) font, which Word uses for the odd character; they are read
//   through the file's ToUnicode maps.
// - BT resets the text matrix, so a font size never carries over from the text object before.
// Tags are only as good as the PDF: where a page's text sits in one tag, the block holds the whole page, one line
// per baseline, and the converter finds the headings in its lines.
//
// joinLines(lines) joins a block's wrapped lines with spaces; a line that ends in a hyphen is joined without one and
// the hyphen kept (Word breaks lines only at real hyphens: third-party, non-compliant).
import fs from "node:fs";
import zlib from "node:zlib";

const WIN = { 0x82: "‚", 0x84: "„", 0x85: "…", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0xa0: " " };
const ESC = { n: "\n", r: "", t: "\t", b: "", f: "" };
const un = (x) => x.replace(/\\(\r?\n|[0-7]{1,3}|[\s\S])/g, (_, c) => (/^\r?\n$/.test(c) ? "" : /^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ESC[c] ?? c))
  .replace(/[\x80-\xff]/g, (ch) => WIN[ch.charCodeAt(0)] ?? ch);

/** Every Flate stream of the file, inflated, in order. */
function* streams(buf) {
  const s = buf.toString("latin1");
  for (let i = 0; (i = s.indexOf("stream", i)) >= 0;) {
    let a = i + 6; if (s[a] === "\r") a++; if (s[a] === "\n") a++;
    const e = s.indexOf("endstream", a); if (e < 0) break; i = e + 9;
    try { yield zlib.inflateSync(buf.subarray(a, e)).toString("latin1"); } catch { /* not Flate */ }
  }
}

/** The file's ToUnicode maps (bfchar and bfrange) merged; a code two maps read differently is dropped, not guessed. */
function toUnicode(buf) {
  const map = new Map(), clash = new Set();
  const set = (code, u) => { if (map.has(code) && map.get(code) !== u) clash.add(code); else map.set(code, u); };
  const uni = (h) => String.fromCodePoint(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16)));
  for (const t of streams(buf)) {
    if (!t.includes("begincmap")) continue;
    for (const blk of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
      for (const [, c, u] of blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) set(c.toUpperCase(), uni(u));
    for (const blk of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
      for (const [, lo, hi, u] of blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const base = parseInt(u, 16);
        for (let c = parseInt(lo, 16), k = 0; c <= parseInt(hi, 16); c++, k++) set(c.toString(16).toUpperCase().padStart(lo.length, "0"), String.fromCodePoint(base + k));
      }
  }
  for (const c of clash) map.delete(c);
  return (h) => { const x = h.replace(/\s+/g, "").toUpperCase(); let out = ""; for (let k = 0; k < x.length; k += 4) out += map.get(x.slice(k, k + 4)) ?? ""; return out; };
}

const STR = String.raw`\((?:[^()\\]|\\[\s\S])*\)`, HEX = String.raw`<[0-9A-Fa-f\s]*>`, NUM = String.raw`-?[\d.]+`;
const TOK = new RegExp([
  String.raw`\[(?<arr>(?:${STR}|${HEX}|[^\]()<])*)\]\s*TJ`,
  String.raw`\((?<str>(?:[^()\\]|\\[\s\S])*)\)\s*(?:Tj|')`,
  String.raw`<(?<hex>[0-9A-Fa-f\s]*)>\s*Tj`,
  String.raw`(?<tm>(?:${NUM}\s+){5}${NUM})\s+Tm`,
  String.raw`(?<td>${NUM}\s+${NUM})\s+(?<tdop>T[dD])\b`,
  String.raw`T\*`,
  String.raw`\/[A-Za-z0-9_+-]+\s+(?<tf>${NUM})\s+Tf`,
  String.raw`\/(?<bdc>[A-Za-z0-9]+)\s*<<(?:[^<>]|<[^<>]*>)*>>\s*BDC`,
  String.raw`\/(?<bmc>[A-Za-z0-9]+)\s+BMC`,
  String.raw`\bEMC\b`, String.raw`\bBT\b`,
].join("|"), "g");

export function pdfBlocks(file) {
  const buf = fs.readFileSync(file), hex = toUnicode(buf), blocks = [];
  let page = 0;
  for (const t of streams(buf)) {
    if (!/\bBT\b/.test(t)) continue;
    page++;
    let m, y = 0, lead = 12, scale = 1, fsz = 12;
    const stack = []; let cur = null, lastY = null;
    const put = (str) => {
      if (stack.includes("Artifact") || !cur) return;
      const sz = Math.abs(scale * fsz);
      if (cur.size === null) cur.size = sz;
      if (lastY !== null && Math.abs(y - lastY) > 1.5 && sz >= cur.size * 0.9) cur.lines.push("");
      if (sz < cur.size * 0.8 && /^\s*\d+\s*$/.test(str)) { cur.marks.push(str.trim()); return; } // a superscript footnote mark
      if (!cur.lines.length) cur.lines.push("");
      cur.lines[cur.lines.length - 1] += str; lastY = y;
      cur.sizes.push(sz);
    };
    TOK.lastIndex = 0;
    while ((m = TOK.exec(t))) {
      const w = m[0], g = m.groups;
      if (g.bdc !== undefined || g.bmc !== undefined) {
        const tag = g.bdc ?? g.bmc; stack.push(tag);
        if (stack.length === 1 && tag !== "Artifact") { cur = { tag, page, lines: [], sizes: [], marks: [], size: null }; lastY = null; }
      } else if (w === "EMC") { stack.pop(); if (!stack.length && cur) { if (cur.lines.some((l) => l.trim())) blocks.push(cur); cur = null; } }
      else if (w === "BT") { scale = 1; y = 0; }
      else if (g.tf !== undefined) fsz = Number(g.tf);
      else if (g.arr !== undefined) {
        let str = "";
        for (const p of g.arr.matchAll(new RegExp(`(${STR})|(${HEX})|(${NUM})`, "g"))) {
          if (p[1]) str += un(p[1].slice(1, -1)); else if (p[2]) str += hex(p[2].slice(1, -1)); else if (Number(p[3]) < -250) str += " ";
        }
        put(str);
      } else if (g.str !== undefined) put(un(g.str));
      else if (g.hex !== undefined) put(hex(g.hex));
      else if (g.tm !== undefined) { const v = g.tm.trim().split(/\s+/).map(Number); scale = Math.abs(v[3]) || Math.abs(v[1]) || scale; y = v[5]; }
      else if (g.td !== undefined) { const dy = Number(g.td.trim().split(/\s+/)[1]); y += dy * scale; if (g.tdop === "TD") lead = -dy * scale; }
      else if (w === "T*") y -= lead;
    }
  }
  return blocks.map((b) => ({ tag: b.tag, page: b.page, size: Math.round(b.sizes.sort((x, z) => x - z)[b.sizes.length >> 1] ?? b.size ?? 0), marks: b.marks,
    lines: b.lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean) }));
}

export const joinLines = (lines) => lines.reduce((s, l) => (!s ? l : /\S-$/.test(s) ? s + l : `${s} ${l}`), "");
