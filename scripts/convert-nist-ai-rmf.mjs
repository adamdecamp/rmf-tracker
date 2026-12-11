// Rebuilds the bundled NIST AI RMF 1.0 profile in data/profiles from NIST's PDF of NIST AI 100-1:
//   node scripts/convert-nist-ai-rmf.mjs <NIST.AI.100-1.pdf> data/profiles [--report]
// The PDF is "Artificial Intelligence Risk Management Framework (AI RMF 1.0)", NIST AI 100-1 (January 2023),
// https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf. It is untagged, so the Core's tables (Tables 1 to 4,
// one per function) are read by position with poppler's pdftotext -bbox (poppler-utils): on a page whose table has
// the "Categories" and "Subcategories" headings, words left of the Subcategories column are the category cell and
// the rest are subcategories. A line that starts at the page's body margin (left of the table), "Continued on next
// page" and the running footer end the table on that page.
//
// The profile is the AI RMF Core as NIST numbers it:
//   GOVERN, MAP, MEASURE, MANAGE   the four functions (headings)
//   GOVERN 1 …                     the 19 categories (headings, with the category's statement as text)
//   GOVERN 1.1 …                   the 72 subcategories (requirements)
// Checks: 4 functions, 19 categories and 72 subcategories, numbered in order with no gaps, and every word of each
// table used. A word split at a line end ("inte-" / "grated") is joined; --report lists each line-end hyphen kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-nist-ai-rmf.mjs <NIST.AI.100-1.pdf> <output folder> [--report]"); process.exit(1); }
const html = execFileSync("pdftotext", ["-bbox", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const pages = html.split("<page ").slice(1).map((p) => [...p.matchAll(/xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</g)]
  .map((m) => ({ x: +m[1], y: +m[2], t: unescape(m[5]) })));
if (!html.includes("AI RMF 1.0") || !pages.some((ws) => ws.some((w) => w.t === "100-1"))) { console.error("This doesn't look like NIST AI 100-1 (AI RMF 1.0)."); process.exit(1); }

// Lines of one column: words grouped by their top edge (within 2 points), left to right.
function linesOf(words) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const r = rows.find((x) => Math.abs(x.y - w.y) < 2);
    if (r) r.words.push(w); else rows.push({ y: w.y, words: [w] });
  }
  return rows.sort((a, b) => a.y - b.y).map((r) => r.words.sort((a, b) => a.x - b.x).map((w) => w.t).join(" "));
}

const left = [], right = [];
let tables = 0;
for (const ws of pages) {
  const sub = ws.find((w) => w.t === "Subcategories"), cat = ws.find((w) => w.t === "Categories" && sub && Math.abs(w.y - sub.y) < 2);
  if (!sub || !cat) continue;
  tables++;
  const body = ws.filter((w) => w.y > sub.y + 5 && w.y < 690);
  // Rows of the table, top to bottom, until a row that starts at the body margin or "Continued on next page".
  const ys = [...new Set(body.map((w) => Math.round(w.y)))].sort((a, b) => a - b);
  let end = Infinity;
  for (const y of ys) {
    const row = body.filter((w) => Math.abs(w.y - y) < 2).sort((a, b) => a.x - b.x);
    if (row[0].x < 93 || row.map((w) => w.t).join(" ") === "Continued on next page") { end = y - 1; break; }
  }
  const cell = body.filter((w) => w.y < end);
  left.push(...linesOf(cell.filter((w) => w.x < sub.x - 2)));
  right.push(...linesOf(cell.filter((w) => w.x >= sub.x - 2)));
}
if (tables < 4) { console.error(`Found ${tables} table pages; the Core's four tables weren't found.`); process.exit(1); }

const hyphens = [];
function join(lines) {
  let s = "";
  for (const l of lines) {
    if (!s) { s = l; continue; }
    if (/[a-z]-$/.test(s) && /^[a-z]/.test(l)) {
      const word = s.match(/(\S+)-$/)[1];
      // A compound split at its hyphen keeps it ("cost-" / "effective"); a word split at a syllable doesn't.
      if (/^(cost|non|end|third|real|well|high|low|long|short|socio|AI|decision|human|risk|context|use|domain|data|time)$/i.test(word)) { s += l; hyphens.push(`${word}-${l.split(" ")[0]}`); }
      else s = s.slice(0, -1) + l;
    } else s += " " + l;
  }
  return s.replace(/\s+/g, " ").trim();
}

const FN = ["GOVERN", "MAP", "MEASURE", "MANAGE"];
const RX_SUB = new RegExp(`^(${FN.join("|")}) (\\d+)\\.(\\d+):\\s*(.*)$`), RX_CAT = new RegExp(`^(${FN.join("|")}) (\\d+):\\s*(.*)$`);
const problems = [];
// Subcategories: the right column, split where a line starts with its ID.
const subs = [];
for (const l of right) {
  const m = l.match(RX_SUB);
  if (m) subs.push({ fn: m[1], c: +m[2], n: +m[3], lines: [m[4]] });
  else if (subs.length) subs.at(-1).lines.push(l);
  else problems.push(`Text before the first subcategory: ${l}`);
}
const cats = [];
for (const l of left) {
  const m = l.match(RX_CAT);
  if (m) cats.push({ fn: m[1], c: +m[2], lines: [m[3]] });
  else if (cats.length) cats.at(-1).lines.push(l);
  else problems.push(`Text before the first category: ${l}`);
}
for (const fn of FN) {
  const cs = cats.filter((c) => c.fn === fn);
  cs.forEach((c, i) => { if (c.c !== i + 1) problems.push(`${fn} ${c.c} is out of order.`); });
  for (const c of cs) {
    const ss = subs.filter((s) => s.fn === fn && s.c === c.c);
    if (!ss.length) problems.push(`${fn} ${c.c} has no subcategories.`);
    ss.forEach((s, i) => { if (s.n !== i + 1) problems.push(`${fn} ${s.c}.${s.n} is out of order.`); });
  }
  for (const s of subs.filter((x) => x.fn === fn)) if (!cs.some((c) => c.c === s.c)) problems.push(`${fn} ${s.c}.${s.n} has no category.`);
}
const want = { GOVERN: [6, 19], MAP: [5, 18], MEASURE: [4, 22], MANAGE: [4, 13] };
for (const fn of FN) {
  const got = [cats.filter((c) => c.fn === fn).length, subs.filter((s) => s.fn === fn).length];
  if (got.join() !== want[fn].join()) problems.push(`${fn}: ${got[0]} categories and ${got[1]} subcategories, not ${want[fn][0]} and ${want[fn][1]}.`);
}
if (cats.length !== 19 || subs.length !== 72) problems.push(`${cats.length} categories and ${subs.length} subcategories, not 19 and 72.`);
for (const x of [...cats, ...subs]) if (!join(x.lines)) problems.push(`${x.fn} ${x.c}${x.n ? `.${x.n}` : ""} has no text.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }

const TITLE = { GOVERN: "Govern", MAP: "Map", MEASURE: "Measure", MANAGE: "Manage" };
const rows = [["ID", "Parent", "Title", "Text", "Type"]];
for (const fn of FN) {
  rows.push([fn, "", TITLE[fn], "", "Domain"]);
  for (const c of cats.filter((x) => x.fn === fn)) {
    rows.push([`${fn} ${c.c}`, fn, "", join(c.lines), "Domain"]);
    for (const s of subs.filter((x) => x.fn === fn && x.c === c.c)) rows.push([`${fn} ${s.c}.${s.n}`, `${fn} ${c.c}`, "", join(s.lines), "Requirement"]);
  }
}
const csv = rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n") + "\n";
fs.writeFileSync(path.join(out, "nist-ai-rmf-1.0.csv"), csv);
console.log(`Wrote ${path.join(out, "nist-ai-rmf-1.0.csv")}: 4 functions, ${cats.length} categories, ${subs.length} subcategories.`);
if (report) console.log(hyphens.length ? `Line-end hyphens kept: ${hyphens.join(", ")}` : "No line-end hyphens kept.");
