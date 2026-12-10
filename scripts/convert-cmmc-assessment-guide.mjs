// Rebuilds a bundled DoD CMMC Assessment Guide profile in data/profiles from DoD's publication:
//   node scripts/convert-cmmc-assessment-guide.mjs <guide.pdf | guide.txt> <level 1|2> data/profiles [--report]
// The guides are DoD's "CMMC Assessment Guide – Level 1" and "– Level 2" (version 2.13, September 2024, DoD-CIO-00002
// and -00003), published by the DoD CIO at https://dodcio.defense.gov/CMMC/Documentation/. Either form reads:
// - the PDF, through scripts/pdf-tagged.mjs (page headers and footers are artifacts and are left out; footnotes and
//   their marks are set smaller than the body text and are dropped);
// - a plain-text extract of the PDF (one line per printed line, a blank line between pages): each page's running header
//   (the requirement's name and "CMMC Assessment Guide – Level N | Version …") and its footnotes are dropped, and the
//   footnote marks those footnotes number are taken out of the text.
//
// The profile holds what the guide adds to the requirement for an assessor: DoD's Further Discussion, its examples, its
// Potential Assessment Considerations and its Key References, under the requirement's statement. The assessment
// objectives, methods and objects (SP 800-171A) and NIST's discussion (SP 800-171) are left out: the CMMC pages already
// show them from the bundled catalog. Output is RAMP's profile import sheet (ID, Parent, Title, Text, Type): each
// domain a heading (AC, AT, …), each requirement under it by its CMMC identifier (AC.L2-3.1.1), titled with the guide's
// name for it. Every requirement of the level must be found once, under the right domain, with the statement the
// bundled CMMC catalog has (data/frameworks/frameworks.json), or the converter stops; --report lists the paragraphs.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfLines } from "./pdf-tagged.mjs";

const [, , src, levelArg, out] = process.argv;
const report = process.argv.includes("--report");
const level = Number(levelArg);
if (!src || !out || ![1, 2].includes(level)) { console.error("Usage: node scripts/convert-cmmc-assessment-guide.mjs <guide.pdf|guide.txt> <1|2> <output folder> [--report]"); process.exit(1); }

// ---- the level's requirements, from the bundled CMMC catalog ----
const bundle = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "data", "frameworks", "frameworks.json"), "utf8"));
const fam = new Map(bundle.r2.families.map((f) => [f.dd, f.title]));
const r2 = new Map(bundle.r2.reqs.map((r) => [r.id, r]));
const known = new Map(), domains = new Map();
for (const r of bundle.cmmc[`l${level}`]) {
  const domain = r.id.slice(0, 2);
  domains.set(domain, fam.get(domain));
  known.set(r.id.toUpperCase(), { id: r.id, domain, text: level === 1 ? r.text : r2.get(r.nist).text });
}

// ---- body lines, page by page: { text, page, gap } (gap: a paragraph break before the line) ----
let lines = [];
if (/\.pdf$/i.test(src)) {
  const raw = pdfLines(src);
  let prev = null;
  for (const l of raw) {
    if (l.size < 11.5) continue; // footnotes, footnote marks, the table of contents
    const gap = !prev || prev.page !== l.page ? false : prev.y - l.y > l.size * 1.45;
    lines.push({ text: l.text.replace(/\s+$/, ""), page: l.page, gap });
    prev = l;
  }
} else {
  const pages = fs.readFileSync(src, "utf8").replace(/\r/g, "").split(/\n\s*\n/);
  let nextNote = 1;
  pages.forEach((pg, p) => {
    let ls = pg.split("\n").map((x) => x.replace(/\s+$/, ""));
    const h = ls.findIndex((x) => /^CMMC Assessment Guide – Level \d \| Version /.test(x));
    if (h >= 0 && h <= 2) ls = ls.slice(h + 1);
    // Footnotes: the page's last lines, from the one that starts with the next footnote's number.
    const notes = [];
    for (let i = 0; i < ls.length; i++) {
      const m = ls[i].match(/^(\d{1,3}) \S/);
      if (m && Number(m[1]) === nextNote && i >= ls.length - 4) {
        for (const x of ls.slice(i).join(" ").matchAll(/(?:^|\s)(\d{1,3}) (?=[A-Z])/g)) if (Number(x[1]) === nextNote) { notes.push(nextNote); nextNote++; }
        ls = ls.slice(0, i);
        break;
      }
    }
    const marks = notes.length ? new RegExp(`(?<=[A-Za-z)\\].,;:”’])(?:${notes.join("|")})(?=[\\s).,;:\\]]|$)`, "g") : null;
    for (const t of ls) lines.push({ text: marks ? t.replace(marks, "") : t, page: p, gap: null });
  });
}

// The guide's name for each requirement, from its table of contents.
const titles = new Map();
for (const l of [...(/\.pdf$/i.test(src) ? pdfLines(src).map((x) => x.text) : fs.readFileSync(src, "utf8").split("\n"))]) {
  const m = l.match(/^([A-Z]{2}\.L\d-[\w.]+) – (.+?)\s*\.{4,}/);
  if (m && known.has(m[1].toUpperCase()) && !titles.has(m[1].toUpperCase())) titles.set(m[1].toUpperCase(), m[2].replace(/\s+/g, " ").trim().replace(/ProTection/, "Protection").replace(/RIsk/, "Risk"));
}

// ---- requirements: from each requirement's heading (its identifier and name in capitals) to the next ----
const HEAD = /^([A-Z]{2}\.L\d-[\w.]+) – (.+)$/;
const isHead = (t) => { const m = t.trim().match(HEAD); return m && known.has(m[1].toUpperCase()) && m[2] === m[2].toUpperCase() ? known.get(m[1].toUpperCase()) : null; };
const sections = [];
for (const l of lines) {
  const k = isHead(l.text);
  if (k) { sections.push({ k, lines: [] }); continue; }
  if (/^Appendix A – /.test(l.text.trim())) { sections.push({ k: null, lines: [] }); continue; }
  sections.at(-1)?.lines.push(l);
}

const MARK = [
  ["objectives", /^ASSESSMENT OBJECTIVES \[NIST SP 800-171A\]/],
  ["methods", /^POTENTIAL ASSESSMENT METHODS AND OBJECTS/],
  ["discussion", /^DISCUSSION \[NIST SP 800-171/],
  ["further", /^FURTHER DISCUSSION$/],
  ["example", /^Examples?( \d+)?$/],
  ["considerations", /^Potential Assessment Considerations$/],
  ["references", /^KEY REFERENCES?$/],
];
// Lines to paragraphs: a bullet starts an item; a PDF line after a wider gap, or a text line after a short one that ends
// a sentence, starts a paragraph. A line-end hyphen joins without a space and is kept (the guide breaks at real hyphens).
function paras(ls, width) {
  const out = [];
  let cur = null;
  for (const l of ls) {
    const t = l.text.trim();
    if (!t) continue;
    const bullet = /^[•▪◦o]\s/.test(t) && !/^o\s[a-z]/.test(t) ? true : /^[•▪]/.test(t);
    const prev = cur?.last ?? "";
    const brk = bullet || !cur || (l.gap === null ? prev.length < width * 0.72 && /[.:?!)”]$/.test(prev) && /^[A-Z“"(]/.test(t) : l.gap);
    if (brk) { cur = { text: bullet ? `• ${t.replace(/^[•▪◦o]\s*/, "")}` : t, last: t, bullet }; out.push(cur); continue; }
    cur.text = /\S-$/.test(cur.text) ? cur.text + t : `${cur.text} ${t}`;
    cur.last = t;
  }
  return out.map((p) => p.text.replace(/\s+/g, " ").trim());
}

const width = Math.max(...lines.map((l) => l.text.trim().length).filter((n) => n < 120)) * 0.95;
const rows = [["ID", "Parent", "Title", "Text", "Type"]];
const problems = [], seen = new Set(), seenDomain = new Set();
const norm = (s) => s.toLowerCase().replace(/(?<=[a-z])-(?=[a-z])/g, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9]+/g, " ").trim();
for (const s of sections.filter((x) => x.k)) {
  const { id, domain, text } = s.k;
  if (seen.has(id)) { problems.push(`${id} appears twice.`); continue; }
  seen.add(id);
  const parts = { statement: [] };
  let at = "statement", ex = 0;
  for (const l of s.lines) {
    const t = l.text.trim();
    const hit = MARK.find(([, re]) => re.test(t));
    if (hit && !(hit[0] === "example" && at === "statement")) {
      at = hit[0] === "example" ? `example${++ex}` : hit[0];
      parts[at] ??= [];
      continue;
    }
    // The domain heading the guide prints before a domain's first requirement belongs to no section.
    if (/^[A-Z][A-Za-z ,&-]+ \([A-Z]{2}\)$/.test(t)) continue;
    (parts[at] ??= []).push(l);
  }
  const stmt = paras(parts.statement, Infinity).join(" ");
  if (norm(stmt) !== norm(text)) problems.push(`${id}: the statement differs from the bundled catalog.\n  guide:   ${stmt}\n  catalog: ${text}`);
  for (const k of ["further", "considerations", "references"]) if (!parts[k]?.length) problems.push(`${id}: no ${k} section.`);
  if (!ex) problems.push(`${id}: no example.`);
  const block = (label, ps) => (ps.length ? `${label}:\n${ps.join("\n")}` : "");
  const text2 = [
    text,
    block("Further discussion", paras(parts.further ?? [], width)),
    ...Array.from({ length: ex }, (_, i) => block(ex > 1 ? `Example ${i + 1}` : "Example", paras(parts[`example${i + 1}`] ?? [], width))),
    block("Potential assessment considerations", paras(parts.considerations ?? [], width)),
    block("Key references", paras(parts.references ?? [], width)),
  ].filter(Boolean).join("\n\n");
  if (!seenDomain.has(domain)) { seenDomain.add(domain); rows.push([domain, "", domains.get(domain), "", "Domain"]); }
  if (rows.findIndex((r) => r[0] === domain) !== rows.length - 1 && rows.at(-1)[1] !== domain) problems.push(`${id}: its domain ${domain} is not together.`);
  rows.push([id, domain, titles.get(id.toUpperCase()) ?? "", text2, "Requirement"]);
  if (report) console.log(`\n== ${id} ${titles.get(id.toUpperCase()) ?? ""}\n${text2}`);
}
for (const [k, v] of known) if (!seen.has(v.id)) problems.push(`${v.id} (${k}) was not found.`);
for (const id of seen) if (!titles.has(id.toUpperCase())) problems.push(`${id}: no title in the table of contents.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(2); }

const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const file = path.join(out, `dod-cmmc-l${level}-assessment-guide.csv`);
fs.writeFileSync(file, rows.map((r) => r.map((c) => cell(String(c ?? ""))).join(",")).join("\n") + "\n");
console.log(`${file}: ${seenDomain.size} domains, ${seen.size} requirements.`);
