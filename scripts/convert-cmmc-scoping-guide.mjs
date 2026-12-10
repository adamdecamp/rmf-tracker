// Rebuilds a bundled DoD CMMC Scoping Guide in data/frameworks from DoD's PDF:
//   node scripts/convert-cmmc-scoping-guide.mjs <guide.pdf> <level 1|2> data/frameworks [--report]
// The guides are DoD's "CMMC Scoping Guide – Level 1" and "– Level 2" (version 2.13, September 2024, DoD-CIO-00005 and
// -00006), published by the DoD CIO at https://dodcio.defense.gov/CMMC/Documentation/. They explain 32 CFR 170.19.
//
// Reads the PDF with poppler's pdftotext -bbox-layout (poppler-utils), which decodes the Level 2 guide's fonts where
// scripts/pdf-tagged.mjs cannot. Each printed line comes with its position; the word heights poppler reports depend on
// the font more than the type size, so the converter does not rely on them, except to drop footnote marks (a number set
// smaller than its line). Headings are the guide's own, listed below and matched whole; the running header and footer
// are dropped by position, and each page's footnotes from the line that starts with the next footnote's number. Bullets
// are printed apart from their text and are joined back to the line beside them.
//
// Output: cmmc-scoping-l<level>.json with the guide's sections in order, each { id, heading, depth, text }; the text is
// paragraphs separated by a blank line, bullets as "• " lines and second-level bullets as "  ◦ " lines; each footnote
// follows the section that cites it as a paragraph "Note N: …". Kept: the
// introduction, purpose and audience, and every section on identifying the CMMC Assessment Scope. Table 1 (asset
// categories and their requirements) repeats 32 CFR 170.19's Tables 1 and 3, which the scope page already shows, so it is
// left out; Table 2 (examples of Security Protection Assets) becomes one bullet per asset type. The converter stops if
// an expected heading is missing or the text still holds a running header.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const [, , src, levelArg, out] = process.argv;
const report = process.argv.includes("--report");
const level = Number(levelArg);
if (!src || !out || ![1, 2].includes(level)) { console.error("Usage: node scripts/convert-cmmc-scoping-guide.mjs <guide.pdf> <1|2> <output folder> [--report]"); process.exit(1); }

// The guide's headings, in order, with their depth (1: a chapter, 2: a section, 3: a use case).
const HEADINGS = {
  1: [[1, "Introduction"], [2, "Purpose and Audience"], [1, "Identifying the CMMC Assessment Scope"], [2, "Level 1 Assessment Scope"], [3, "In-Scope Assets"], [3, "Out-of-Scope Assets"], [3, "Specialized Assets"],
    [1, "Additional Guidance on Level 1 Scoping"]],
  2: [[1, "Introduction"], [2, "Purpose and Audience"], [1, "Identifying the CMMC Assessment Scope"], [2, "CMMC Asset Categories"], [1, "Additional Guidance on Level 2 Scoping"], [2, "CUI Assets"],
    [2, "Security Protection Assets/Security Protection Data"], [2, "Contractor Risk Managed Assets"], [2, "Specialized Assets"], [2, "Out-of-Scope Assets"], [2, "Defining the CMMC Assessment Scope"],
    [2, "Separation Techniques"], [2, "External Service Provider Considerations"], [2, "Use Cases"], [3, "FCI and CUI in the Same Assessment Scope"], [3, "FCI and CUI in Different Assessment Scopes"],
    [3, "Use of Enclaves"], [3, "Security Protection Data"]],
}[level];

const pdf = fs.readFileSync(src);
const html = execFileSync("pdftotext", ["-bbox-layout", src, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
const ent = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'");

// ---- lines: { page, x, y, words, text } ----
const lines = [];
[...html.matchAll(/<page [^>]*>([\s\S]*?)<\/page>/g)].forEach((pg, p) => {
  const ls = [];
  for (const l of pg[1].matchAll(/<line xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([\s\S]*?)<\/line>/g)) {
    const words = [...l[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((w) => ({ x: +w[1], h: +w[3] - +w[2], t: ent(w[4]) }));
    if (words.length) ls.push({ page: p, x: +l[1], y: +l[2], words, text: words.map((w) => w.t).join(" ") });
  }
  ls.sort((a, b) => a.y - b.y || a.x - b.x);
  lines.push(...ls);
});

// ---- body: from the Introduction heading to the back cover; no running headers, footers, footnotes or blank pages ----
const start = lines.findIndex((l) => l.y > 60 && l.text === "Introduction");
let body = [];
const notes = []; // { page, n, text } of each footnote
let nextNote = 1, notePage = -1;
for (const l of lines.slice(start)) {
  if (l.y < 60 || l.y > 725) continue; // the running header (the chapter's name) and the footer (title, version, page)
  if (l.text === "NOTICES") break; // the back cover
  if (l.text === "This page intentionally left blank.") continue;
  const m = l.text.match(/^(\d{1,2}) [A-Z]/);
  if (m && Number(m[1]) === nextNote && l.y > 450 && l.x < 80) { notes.push({ page: l.page, n: nextNote, text: l.text.replace(/^\d+ /, "") }); nextNote++; notePage = l.page; continue; }
  if (l.page === notePage) { notes.at(-1).text += ` ${l.text}`; continue; } // the rest of a page's footnotes
  body.push(l);
}
// Footnote marks: footnote N's number, set smaller than the words beside it, on the footnote's page (once).
for (const { page, n } of notes) {
  const isMark = (ws, k) => ws[k].t === String(n) && k > 0 && ws[k].h < Math.max(ws[k - 1].h, ws[k + 1]?.h ?? 0) * 0.8;
  const l = body.find((x) => x.page === page && x.words.some((_, k) => isMark(x.words, k)));
  if (!l) { console.error(`Footnote ${n}: its mark was not found on its page.`); process.exit(2); }
  const i = l.words.findIndex((_, k) => isMark(l.words, k));
  l.words = l.words.filter((_, k) => k !== i);
  l.note = n;
  l.text = l.words.map((w) => w.t).join(" ");
}
// Bullets: "•" printed beside the first line of its item; a second-level item begins with "o".
const marks = body.filter((l) => l.text === "•");
body = body.filter((l) => l.text !== "•");
for (const b of marks) {
  const t = body.find((m) => m.page === b.page && Math.abs(m.y - b.y) < 4 && m.x > b.x && !m.bullet);
  if (t) t.bullet = 1;
}
for (const l of body) if (/^o [a-z]/.test(l.text) && l.x > 80) { l.bullet = 2; l.text = l.text.slice(2); }
const seq = body;
const isHead = (t) => HEADINGS.find(([, h]) => h === t);

// ---- tables ----
// Table 1 is left out: from its caption to the line that follows the table, which starts at the left margin in the body size
// after "Assets that are not in the Level 2 CMMC Assessment Scope" and its rows (the next heading).
const out1 = [];
let skip = false, table2 = null;
for (const l of seq) {
  if (/^Table 1\. /.test(l.text)) { skip = true; continue; }
  if (skip) { if (isHead(l.text)) skip = false; else continue; }
  if (/^Table 2\. /.test(l.text)) { table2 = { rows: [], items: [] }; out1.push({ ...l, table2: true }); continue; }
  if (table2 && !table2.done) {
    // Each asset type's name is centred beside its examples: an example belongs to the nearest name.
    if (/^In addition, the OSA is required to:/.test(l.text)) {
      table2.done = true;
      for (const it of table2.items) table2.rows.reduce((a, r) => (Math.abs(r.y - it.y) < Math.abs(a.y - it.y) ? r : a)).items.push(it.text);
      out1.push(l); continue;
    }
    if (/^(Asset Type|Security Protection Asset Examples)/.test(l.text)) continue;
    const m = l.x < 150 && l.text.match(/^(People|Technology|Facilities)\s*(.*)$/);
    if (m) { table2.rows.push({ kind: m[1], y: l.y, items: [] }); if (!m[2]) continue; l.text = m[2]; }
    if (l.bullet || /^•/.test(l.text)) table2.items.push({ y: l.y, text: l.text.replace(/^•\s*/, "") });
    else if (table2.items.length) table2.items.at(-1).text += ` ${l.text}`;
    continue;
  }
  out1.push(l);
}
if (level === 2) {
  if (!table2 || table2.rows.map((r) => r.kind).join() !== "People,Technology,Facilities" || table2.rows.some((r) => r.items.length < 3)) {
    console.error("Table 2 (Security Protection Asset examples) was not read as three rows of examples.", JSON.stringify(table2?.rows)); process.exit(2);
  }
}

// ---- sections and paragraphs ----
const problems = [];
const sections = [];
let cur = null, prev = null;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
for (const l of out1) {
  const h = !l.bullet && isHead(l.text);
  if (h) {
    if (cur && cur.heading === l.text && !cur.paras.length) continue;
    if (sections.some((x) => x.heading === l.text)) { problems.push(`The heading "${l.text}" appears twice.`); continue; }
    cur = { heading: l.text, depth: h[0], paras: [] }; sections.push(cur); prev = null; continue;
  }
  if (!cur) continue;
  if (l.table2) { cur.paras.push({ text: `${l.text}:`, bullet: 0 }); for (const r of table2.rows) cur.paras.push({ text: `${r.kind}: ${r.items.join("; ")}`, bullet: 1 }); prev = null; continue; }
  const gap = prev && prev.page === l.page ? l.y - prev.y : 0;
  const last = cur.paras.at(-1);
  const newPara = !prev || l.bullet || gap > 17.5 || (last?.bullet && l.x < last.x - 5) || (prev.page !== l.page && /[.:;]$/.test(last?.text ?? "") && l.x <= 73 && /^[A-Z]/.test(l.text) && !last?.bullet);
  const text = l.text.trim();
  if (l.note) (cur.notes ??= []).push(l.note);
  if (newPara) cur.paras.push({ text, bullet: l.bullet ?? 0, x: l.x });
  else last.text = /\S-$/.test(last.text) && /^[a-z]/.test(text) ? last.text + text : `${last.text} ${text}`;
  prev = l;
}
// A footnote follows the section its mark is in, as a paragraph of its own.
for (const sec of sections) for (const n of sec.notes ?? []) sec.paras.push({ text: `Note ${n}: ${notes.find((x) => x.n === n).text.replace(/\s+/g, " ").trim()}`, bullet: 0 });
const heads = sections.map((s) => s.heading);
for (const [, h] of HEADINGS) if (!heads.includes(h)) problems.push(`Missing the heading "${h}".`);
const result = sections.map((s) => ({
  id: slug(s.heading), heading: s.heading, depth: s.depth,
  text: s.paras.map((p, i) => {
    const t = p.text.replace(/\s+/g, " ").trim();
    const line = p.bullet === 1 ? `• ${t}` : p.bullet === 2 ? `  ◦ ${t.replace(/^o\s+/, "")}` : t;
    const prevP = s.paras[i - 1];
    return i === 0 ? line : p.bullet && prevP && (prevP.bullet || /:$/.test(prevP.text)) ? `\n${line}` : `\n\n${line}`;
  }).join(""),
}));
for (const s of result) if (/CMMC (Assessment Scope|Scoping Guide) – Level \d \| Version|^\d+$/m.test(s.text)) problems.push(`${s.heading}: a running header or page number is left in the text.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(2); }

const doc = {
  title: `CMMC Scoping Guide – Level ${level}`,
  level, version: "2.13", published: "September 2024", document: level === 1 ? "DoD-CIO-00005" : "DoD-CIO-00006",
  publisher: "DoD CIO",
  source: `DoD CIO PDF, SHA-256 ${crypto.createHash("sha256").update(pdf).digest("hex")}; converted by scripts/convert-cmmc-scoping-guide.mjs`,
  license_note: "U.S. Government work (DoD), DISTRIBUTION STATEMENT A: approved for public release, distribution unlimited. Layout converted; text unchanged.",
  sections: result,
};
if (report) for (const s of result) console.log(`\n${"#".repeat(s.depth + 1)} ${s.heading}\n${s.text}`);
const file = path.join(out, `cmmc-scoping-l${level}.json`);
fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
console.log(`${file}: ${result.length} sections.`);
