// Rebuilds the bundled NIST SP 800-146 profile in data/profiles from NIST's official PDF of the publication:
//   node scripts/convert-nist-sp800-146.mjs <sp800-146.pdf> data/profiles [--report]
// The PDF is "NIST Special Publication 800-146, Cloud Computing Synopsis and Recommendations" (May 2012), published
// by NIST at https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-146.pdf
// (DOI 10.6028/NIST.SP.800-146). It needs nothing beyond Node: the text is read from the PDF's page content (Word
// output: Flate streams, WinAnsi text), the same way scripts/convert-dhs-4300a.mjs reads DHS 4300A. Page headers and
// footers are marked as artifacts in the PDF and are left out.
//
// SP 800-146 is guidance, not a control catalog: what it recommends is in its recommendation sections, which this
// converter takes as the profile and nothing else. Output is RAMP's profile import sheet (ID, Parent, Title, Text,
// Type): each chapter with recommendations is a heading (3, 5, 6, 7, 9), each recommendation section under it is a
// sub-heading (3.4, 5.6, 6.6, 7.6, 9.1 to 9.5; its introduction as the text), and each bulleted recommendation is a
// requirement, titled with NIST's run-in heading ("Terminology", "Data Protection") and ID'd in order within its
// section (3.4.1, 3.4.2, …; NIST bullets them without numbers). The text is NIST's, wrapped lines joined; a line-end
// hyphen is kept (the PDF breaks lines only at real hyphens: e-Discovery, well-documented), and --report lists each.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import zlib from "node:zlib";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-nist-sp800-146.mjs <sp800-146.pdf> <output folder> [--report]"); process.exit(1); }

// ---- Text lines from the PDF's content streams, one per baseline, artifacts (headers, footers) left out ----
// (as in scripts/convert-dhs-4300a.mjs)
const WIN = { 0x82: "‚", 0x84: "„", 0x85: "…", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0xa0: " " };
// String escapes: a backslash before a line break continues the string, \ddd is octal, \n \r \t \b \f are controls,
// and before any other character the backslash is dropped.
const ESC = { n: "\n", r: "", t: "\t", b: "", f: "" };
const un = (x) => x.replace(/\\(\r?\n|[0-7]{1,3}|[\s\S])/g, (_, c) => (/^\r?\n$/.test(c) ? "" : /^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ESC[c] ?? c))
  .replace(/[\x80-\xff]/g, (ch) => WIN[ch.charCodeAt(0)] ?? ch);
function pdfLines(file) {
  const buf = fs.readFileSync(file), s = buf.toString("latin1"), lines = [];
  for (let i = 0; (i = s.indexOf("stream", i)) >= 0;) {
    let a = i + 6; if (s[a] === "\r") a++; if (s[a] === "\n") a++;
    const e = s.indexOf("endstream", a); if (e < 0) break;
    i = e + 9;
    let t; try { t = zlib.inflateSync(buf.subarray(a, e)).toString("latin1"); } catch { continue; }
    if (!/\bBT\b/.test(t)) continue;
    const tok = /\[((?:[^\]\\]|\\[\s\S])*)\]\s*TJ|\(((?:[^()\\]|\\[\s\S])*)\)\s*Tj|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]\b|T\*|\/Artifact\b[^\n]*BDC|\bEMC\b|\/[A-Za-z0-9]+\s*<<[^>]*>>\s*BDC|\/[A-Za-z0-9]+\s+BMC/g;
    let m, y = 0, lead = 12, size = 12, cur = "", curY = null;
    const marks = []; // marked-content stack: true for an artifact
    const put = (str) => {
      if (marks.includes(true)) return;
      if (curY !== null && Math.abs(y - curY) > 1.5) { lines.push(cur); cur = ""; }
      curY = y; cur += str;
    };
    while ((m = tok.exec(t))) {
      const w = m[0];
      if (w.startsWith("/Artifact")) { marks.push(true); continue; }
      if (/(BDC|BMC)$/.test(w)) { marks.push(false); continue; }
      if (w === "EMC") { marks.pop(); continue; }
      if (m[1] !== undefined) { let str = ""; for (const p of m[1].matchAll(/\(((?:[^()\\]|\\[\s\S])*)\)|(-?\d+\.?\d*)/g)) { if (p[1] !== undefined) str += un(p[1]); else if (Number(p[2]) < -250) str += " "; } put(str); }
      else if (m[2] !== undefined) put(un(m[2]));
      else if (m[3] !== undefined) { size = Math.abs(Number(m[6])) || size; y = Number(m[8]); }
      else if (m[9] !== undefined) { y += Number(m[10]) * size; if (w.endsWith("TD")) lead = -Number(m[10]) * size; }
      else if (w === "T*") y -= lead;
    }
    if (cur) lines.push(cur);
  }
  return lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

const all = pdfLines(pdf);
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, all.join("\n")); // the extracted lines, to check the reading
const head = all.slice(0, 15).join(" ");
if (!/Special Publication 800-146/.test(head) || !/Cloud Computing Synopsis/.test(head)) { console.error("This doesn't look like NIST SP 800-146 (Cloud Computing Synopsis and Recommendations)."); process.exit(1); }

// ---- The sections that carry recommendations, and how many each has as NIST published it ----
// Chapter headings read "9. General Recommendations"; section headings "9.1 Management". The contents lines have
// dots and a page number after them, so only the last occurrence of each heading (in the body) counts.
const CHAPTERS = { 3: "Typical Commercial Terms of Service", 5: "Software-as-a-Service Environments", 6: "Platform-as-a-Service Cloud Environments", 7: "Infrastructure-as-a-Service Cloud Environments", 9: "General Recommendations" };
const SECTIONS = [
  ["3.4", "Recommendations", 6], ["5.6", "Recommendations for Software as a Service", 4], ["6.6", "Recommendations for Platform as a Service", 8],
  ["7.6", "Recommendations for Infrastructure as a Service", 6], ["9.1", "Management", 9], ["9.2", "Data Governance", 6],
  ["9.3", "Security and Reliability", 7], ["9.4", "Virtual Machines", 2], ["9.5", "Software and Applications", 6],
];
const problems = [];
const lineOf = (text) => { const i = all.lastIndexOf(text); if (i < 0) problems.push(`Heading not found: ${text}`); return i; };
// Where a section ends: the next numbered heading ("4. General …", "9.2 Data …") or an appendix.
const isHeading = (l) => /^(\d+\.(\d+)? [A-Z]|Appendix [A-Z]—)/.test(l) && !/\.{5}/.test(l);

// A recommendation starts with NIST's run-in heading: a few capitalized words (short words such as "and", "of",
// "to" aside) ending in a full stop, then the sentence. A continuation line never reads that way (its words after
// the first are lower-case). The counts above check it.
const SMALL = new Set(["and", "of", "to", "for", "from", "the", "a", "on", "in", "vs."]);
const runIn = (l) => {
  const m = /^([A-Z][^.]{1,60})\. (.*)$/.exec(l);
  if (!m) return null;
  const words = m[1].split(" ");
  return words.length <= 6 && words.every((w) => /^[A-Z(]/.test(w) || SMALL.has(w)) ? { title: m[1], rest: m[2] } : null;
};

// A footnote: its number alone on a line after the text that cites it, and again before the footnote's own text,
// which runs to the next recommendation. Both are left out.
function dropFootnotes(lines) {
  const seen = new Set(), kept = [];
  let inNote = false;
  for (const l of lines) {
    if (/^\d{1,2}$/.test(l)) { inNote = seen.has(l); seen.add(l); continue; }
    if (inNote && !runIn(l)) continue;
    inNote = false; kept.push(l);
  }
  return kept;
}

const joins = [];
function unwrap(lines) {
  let s = "";
  for (const l of lines) {
    if (!s) { s = l; continue; }
    const m = /(\S+)-$/.exec(s);
    if (m) { joins.push(`${m[1]}-${l.split(" ")[0]}`); s += l; } else s += " " + l;
  }
  return s;
}

const rows = [];
const intro = (from, to) => unwrap(dropFootnotes(all.slice(from + 1, to)));
const chapters = Object.entries(CHAPTERS).map(([n, title]) => ({ n, title, at: lineOf(`${n}. ${title}`) }));
for (const c of chapters) {
  const first = all.findIndex((l, i) => i > c.at && /^\d+\.\d+ [A-Z]/.test(l));
  // A chapter heading carries no text of its own, except General Recommendations, whose introduction comes before 9.1.
  rows.push({ id: c.n, parent: "", title: c.title, text: c.n === "9" ? intro(c.at, first) : "", type: "Domain" });
  for (const [id, title, count] of SECTIONS.filter((s) => s[0].split(".")[0] === c.n)) {
    const at = lineOf(`${id} ${title}`);
    let end = at + 1; while (end < all.length && !isHeading(all[end])) end++;
    const lines = dropFootnotes(all.slice(at + 1, end));
    const firstRec = lines.findIndex((l) => runIn(l));
    rows.push({ id, parent: c.n, title, text: unwrap(lines.slice(0, Math.max(firstRec, 0))), type: "Domain" });
    let cur = null, seq = 0;
    for (const l of lines.slice(firstRec)) {
      const r = runIn(l);
      if (r) { if (cur) rows.push(cur); seq++; cur = { id: `${id}.${seq}`, parent: id, title: r.title, lines: [r.rest], type: "Requirement" }; }
      else cur.lines.push(l);
    }
    if (cur) rows.push(cur);
    if (seq !== count) problems.push(`${id}: ${seq} recommendations, NIST lists ${count}`);
  }
}
for (const r of rows) if (r.lines) { r.text = unwrap(r.lines); delete r.lines; }

const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const file = `${out}/nist-sp800-146.csv`;
fs.writeFileSync(file, ["ID,Parent,Title,Text,Type", ...rows.map((r) => [r.id, r.parent, r.title, r.text, r.type].map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n");
const reqs = rows.filter((r) => r.type === "Requirement");
console.log(`${file}: ${chapters.length} chapters, ${reqs.length} recommendations`);
for (const [id, title] of SECTIONS) console.log(`  ${id} ${title}: ${reqs.filter((r) => r.parent === id).length}`);
if (problems.length) { console.log("Check:"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
if (report) { console.log("Line-end hyphens (kept):"); for (const j of [...new Set(joins)].sort()) console.log("  " + j); }
