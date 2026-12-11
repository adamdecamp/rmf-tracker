// Rebuilds the bundled GSA Order CIO 2100.1 profile in data/profiles from GSA's PDF of the Order and its handbook:
//   node scripts/convert-gsa-2100-1.mjs "Combined CC051125 CIO 21001R IT Security Policy.pdf" data/profiles
// The PDF is the one the GSA directives library links for CIO 2100.1R, GSA Information Technology (IT) Security
// Policy (signed 6/16/2026): https://www.gsa.gov/directives/files/?file=2026-06%2FCombined%20CC051125%20CIO%2021001R%20IT%20Security%20Policy.pdf
// It holds the Order and, after it, the GSA Cybersecurity Handbook for the Order. It is read with poppler's
// pdftotext -layout (poppler-utils), one line at a time, with page numbers, running heads ("CIO 2100.1R", "GSA
// Cybersecurity Handbook") and the zero-width spaces the PDF puts after list markers left out.
// Both parts number their text 1. → 1.1 → a. → (1), with roman numerals (i., ii.) for a few lists. The profile keeps
// that numbering, with the handbook's items prefixed "Handbook": Order Sections 1 to 3 (without 1.6 Definitions) and
// Handbook Sections 4 to 9 (roles, then the Identify, Protect, Detect, Respond and Recover policies; the Order covers
// Govern). A numbered item with items under it is a heading over them; one with none is a requirement. Text without a
// number continues the item before it, a paragraph or bullet (●) per line.
// Handbook 5.2.h and 5.2.i have the same text in the PDF; both are kept as written.
// Checks: each level's numbers run in order, every letter and digit of those sections lands in the profile, and the
// counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 709, requirements: 595 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-gsa-2100-1.mjs <CIO 2100.1R PDF> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8").replace(/[​ ]/g, " ");
const problems = [];
if (!/CIO 2100\.1R/.test(raw) || !/__6\/16\/2026_/.test(raw) || !/GSA Order CIO 2100\.1R GSA IT Security Policy\s+June 16, 2026/.test(raw)) problems.push("This isn't CIO 2100.1R of 6/16/2026 with its handbook.");
const FURNITURE = [/^\d{1,2}$/, /^CIO 2100\.1R$/, /^GSA Cybersecurity Handbook$/, /^GSA$/];
// Lines, with "" where the PDF leaves a blank line.
const all = raw.replace(/\f/g, "\n").split("\n").map((l) => l.trim()).filter((l) => !FURNITURE.some((re) => re.test(l)));
const find = (re, from = 0) => all.findIndex((l, i) => i >= from && re.test(l));
const orderFrom = find(/^1\.\s+General Services Administration \(GSA\) Information Security$/, find(/^3\.1\s+Organizational Context\.{3,}/));
const hbTitle = find(/^Office of the Chief Information Officer GSA$/, orderFrom);
const hbFrom = find(/^4\.\s+Security Roles and Responsibilities$/, find(/^9\.2 Incident Recovery Communication\.{3,}/, hbTitle));
if (orderFrom < 0 || hbTitle < orderFrom || hbFrom < hbTitle) { console.error("The Order's and handbook's sections weren't found."); process.exit(1); }
const PARTS = [
  { prefix: "", lines: all.slice(orderFrom, hbTitle), first: 1, sections: 3, skip: ["1.6"] },
  { prefix: "Handbook ", lines: all.slice(hbFrom), first: 4, sections: 9, skip: [] },
];

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const LOWER = [..."abcdefghijklmnopqrstuvwxyz"];
const DIGITS = Array.from({ length: 60 }, (_, i) => String(i + 1));
// Item styles below the subsection, outermost first.
const STYLES = [
  { seq: LOWER, re: /^([a-z])\.\s+/, fmt: (v) => v },
  { seq: DIGITS, re: /^\((\d+)\)\s*/, fmt: (v) => `(${v})` },
  { seq: LOWER, re: /^\(([a-z])\)\s*/, fmt: (v) => `(${v})` },
  { seq: ROMAN, re: /^([ivx]+)\.\s+/, fmt: (v) => v },
];
const rows = [];
let got = "", want = "";
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
for (const part of PARTS) {
  const L = part.lines;
  // Markers on each line, read with one line of lookahead for "i.": a numeral when "ii." follows it.
  const markerAt = (k) => {
    const l = L[k];
    const sec = /^(\d+)\.\s+(\S.*)$/.exec(l), sub = /^(\d+)\.(\d+)\s+(\S.*)$/.exec(l);
    if (sub) return { kind: "sub", a: Number(sub[1]), b: Number(sub[2]), rest: sub[3] };
    if (sec) return { kind: "sec", a: Number(sec[1]), rest: sec[2] };
    const hits = STYLES.map((st, i) => ({ i, m: st.re.exec(l) })).filter((x) => x.m && STYLES[x.i].seq.includes(x.m[1]));
    return hits.length ? { kind: "item", hits, rest: l } : null;
  };
  let sec = 0, sub = 0, skipping = false;
  const stack = []; // open items under the current subsection: { style, v, row }
  let cur = null, blank = false;
  const open = (id, parent, title, text) => {
    const row = { id: part.prefix + id, parent: parent ? part.prefix + parent : "", title, lines: text ? [text] : [], type: "Requirement" };
    if (parent) { const p = rows.find((r) => r.id === part.prefix + parent); if (p) p.type = "Domain"; }
    if (!skipping) rows.push(row);
    return row;
  };
  for (let k = 0; k < L.length; k++) {
    const l = L[k];
    if (!l) { blank = true; continue; }
    want += l;
    const mk = markerAt(k);
    if (mk?.kind === "sec" && mk.a === (sec ? sec + 1 : part.first) && mk.a <= part.sections && !/[.;:,]$/.test(mk.rest)) {
      sec = mk.a; sub = 0; stack.length = 0; skipping = false;
      let title = mk.rest;
      // A title that wraps: "1. General Services Administration (GSA) Information Security" / "Program".
      while (L[k + 1] && !markerAt(k + 1) && L[k + 1].length < 40 && !/[.:]$/.test(L[k + 1])) { title += ` ${L[++k]}`; want += L[k]; }
      cur = open(String(sec), "", title, "");
      got += sec + title; blank = false; continue;
    }
    if (mk?.kind === "sub" && mk.a === sec && mk.b === sub + 1) {
      sub = mk.b; stack.length = 0;
      skipping = part.skip.includes(`${sec}.${sub}`);
      let title = mk.rest;
      // "4.6 Senior Agency Official (SAO) for Controlled Unclassified Information" / "(CUI)".
      if (/^\([A-Z]+\)$/.test(L[k + 1] ?? "")) { title += ` ${L[++k]}`; want += L[k]; }
      cur = open(`${sec}.${sub}`, String(sec), title, "");
      got += `${sec}${sub}${title}`; blank = false; continue;
    }
    if (mk?.kind === "item" && sub) {
      const next = (() => { for (let j = k + 1; j < L.length; j++) { const n = L[j] && markerAt(j); if (n) return n; } return null; })();
      const fits = mk.hits.filter(({ i, m }) => {
        const d = stack.findIndex((s) => s.style === i);
        if (d >= 0) return STYLES[i].seq.indexOf(m[1]) === STYLES[i].seq.indexOf(stack[d].v) + 1;
        return m[1] === STYLES[i].seq[0] && i > (stack.at(-1)?.style ?? -1);
      });
      // "i." is a numeral when "ii." comes next, and the next letter otherwise.
      const pick = fits.length > 1 ? fits.find(({ i }) => (STYLES[i].seq === ROMAN) === (next?.kind === "item" && next.hits.some((h) => h.m[1] === "ii"))) : fits[0];
      if (pick) {
        const d = stack.findIndex((s) => s.style === pick.i);
        stack.length = d >= 0 ? d : stack.length;
        const parentId = stack.length ? stack.at(-1).id : `${sec}.${sub}`;
        const id = `${sec}.${sub}.${[...stack.map((s) => STYLES[s.style].fmt(s.v)), STYLES[pick.i].fmt(pick.m[1])].join(".")}`;
        cur = open(id, parentId, "", l.slice(pick.m[0].length));
        stack.push({ style: pick.i, v: pick.m[1], id });
        got += l; blank = false; continue;
      }
    }
    if (!cur) { problems.push(`${part.prefix}text before Section ${part.first}: ${l.slice(0, 60)}`); continue; }
    // A blank line or a bullet starts a new paragraph, unless the one before stopped mid-sentence at a page break.
    const prev = cur.lines.at(-1);
    if (prev === undefined) cur.lines.push(l);
    else if ((blank && /[.:;?!)”"]$/.test(prev)) || /^[●○■]/.test(l)) cur.lines.push(l);
    else cur.lines[cur.lines.length - 1] = /\S-$/.test(prev) && /^[a-z]/.test(l) ? prev + l : `${prev} ${l}`;
    got += l; blank = false;
  }
  if (sec !== part.sections) problems.push(`${part.prefix || "Order "}ends at Section ${sec}, not ${part.sections}.`);
}
for (const r of rows) {
  if (r.type === "Domain" && !r.title && r.lines.length) { /* an item's own text stays its text */ }
  r.text = r.lines.join("\n"); delete r.lines;
}
const ids = new Set();
for (const r of rows) { if (ids.has(r.id)) problems.push(`Duplicate ID ${r.id}.`); ids.add(r.id); }
if (an(got) !== an(want)) {
  const a = an(got), b = an(want); let i = 0; while (i < a.length && a[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${a.slice(i, i + 60)}" vs PDF "${b.slice(i, i + 60)}".`);
}
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.slice(0, 30).join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "gsa-cio-2100-1r.csv"), csv(rows));
console.log(`gsa-cio-2100-1r.csv: ${rows.length} rows, ${reqs} requirements.`);
