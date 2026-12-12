// Rebuilds the bundled DHS 4300B.102 profile in data/profiles from a PDF of the instruction:
//   node scripts/convert-dhs-4300b-102.mjs <instruction.pdf> data/profiles
// The PDF is "DHS National Security Systems: Control Guidance", DHS Instruction 4300B.102, Version 10.1, issued
// 11/21/2018 (176 pages). DHS doesn't post it; the copy used was attached to a federal contract solicitation
// ("Attachment 20 - 4300B.102 National Security Systems Control Guidance.pdf"). Reads the words' positions with
// poppler's pdftotext -bbox and the table's ruling lines with pdftocairo -svg.
//
// The profile: sections 1.0 to 6.13 of the instruction as numbered (6.0 a heading over 6.1 to 6.13; the three
// unnumbered paragraphs after 6.8 stay in 6.8's text, and there is no 6.9 in the PDF), then the control table of
// section 7.0: each family title page ("Access Control (AC)") is a heading, ID'd by its letters, and each table row a
// requirement, ID'd and titled as printed (AC-1, AC-2(1); a title the table sets on two or three lines is one line).
// A row's text is its "Combined Security Control Text with Defined Values (NIST/CNSS/DHS)" column, then the
// Cybersecurity Framework subcategories the ID column lists under the ID (as printed, "Protect Function: PR.AC-1, …"),
// then its "Supplemental Policy Guidance" column after a line "Supplemental Policy Guidance:", then the columns the
// row has an X in, as "C: H, M, L; I: H, M; A: …" (the table's own letters: confidentiality, integrity, availability;
// high, moderate, low). Bold italics and purple highlighting aren't kept. Lines in a cell are joined into paragraphs;
// a paragraph ends at a blank line, and a list item ("a.", "1.", "(1)") starts a line of its own.
// Left out: the cover, the contents, section 7.0's "See table below", and section 8.0 (abbreviations).
// Checks: the first page names Instruction 4300B.102, Version 10.1, of 11/21/2018; every table page has the table's
// column rules where the header puts them; no word crosses a column rule; every row has an ID, a title and control
// text; the family pages are the 18 families in order; IDs are unique.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-dhs-4300b-102.mjs <instruction.pdf> <output folder>"); process.exit(1); }
const problems = [];
const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

// ---- Words, by page. The bold italic values have a shorter box than the text around them but the same top, so lines
// are grouped by the words' tops. Words that touch (the PDF sets "AC-1" as "AC", "-", "1") are joined. ----
const html = execFileSync("pdftotext", ["-bbox", pdf, "-"], { maxBuffer: 1 << 28 }).toString("utf8");
const pages = html.split("<page ").slice(1).map((pg, i) => ({
  page: i + 1,
  height: +pg.match(/height="([\d.]+)"/)[1],
  words: [...pg.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((m) => ({ x: +m[1], y: +m[2], x2: +m[3], y2: +m[4], t: ent(m[5]) })),
}));
function lines(words) {
  const ls = [];
  for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = ls.find((l) => Math.abs(l.y - w.y) < 2.5);
    if (l) l.words.push(w); else ls.push({ y: w.y, words: [w] });
  }
  for (const l of ls) {
    l.words.sort((a, b) => a.x - b.x);
    l.x = l.words[0].x;
    l.t = l.words.reduce((s, w, k) => s + (k && w.x - l.words[k - 1].x2 > 0.5 ? " " : "") + w.t, "");
  }
  return ls.sort((a, b) => a.y - b.y);
}

// Page 129 draws its shaded cells as glyphs: "■■■■■■■■■" and "111111111" across the impact columns, "Ill" and "•"
// across the ID column. They're dropped (and counted). Page 131 draws one row rule as a run of dashes; it's taken as a
// rule. Footnote 2 (page 158, under the table) and its mark after "Computer Matching Agreements" are left out.
let artifacts = 0;
for (const p of pages) p.words = p.words.filter((w) => {
  const junk = (/^(?:■{9}|1{9})$/.test(w.t) && w.x > 188 && w.x2 < 354) || (/^(?:Ill|•)$/.test(w.t) && w.x < 37);
  if (junk) artifacts++;
  return !junk;
});
const dashRules = {};
for (const p of pages) p.words = p.words.filter((w) => {
  if (!/^-{40,}$/.test(w.t)) return true;
  (dashRules[p.page] ??= []).push({ y: (w.y + w.y2) / 2, x: w.x - 3, x2: w.x2 });
  return false;
});
if (Object.keys(dashRules).join() !== "131") problems.push(`dash rules on pages ${Object.keys(dashRules).join(", ")}`);
{
  const p = pages[157], k = p.words.findIndex((w) => w.t === "2" && w.y2 - w.y < 18 && p.words[p.words.indexOf(w) - 1]?.t === "Agreements");
  const fn = p.words.findIndex((w) => w.t === "2" && w.x < 40 && w.y > 460);
  if (k < 0 || fn < 0) problems.push("footnote 2 not found on page 158");
  else p.words = p.words.filter((w, i) => i !== k && !(w.y >= p.words[fn].y - 1 && !(w.t === "158" && w.y > 540)));
}
if (artifacts !== 7) problems.push(`${artifacts} shading glyphs dropped, expected 7`);
const first = lines(pages[0].words).map((l) => l.t).join(" ");
if (!/Instruction Number: 4300B\.102/.test(first) || !/Version Number: 10\.1/.test(first) || !/Issue Date: 11\/21\/2018/.test(first)) { console.error("This doesn't look like DHS Instruction 4300B.102, Version 10.1 (11/21/2018)."); process.exit(1); }

// ---- Paragraphs from a cell's lines ----
// A list item starts a line of its own, except after a comma ("Functions: (1) Identify, (2) Protect," over "(3) Detect")
// or, for a "(n)" item, after a word ("not to exceed forty-five" over "(45) days").
const soft = [];
const ITEM = /^(?:•|[a-z]\.|\d{1,2}\.|\(\d{1,2}\)|\([a-z]\))\s/;
// A paragraph ends at a blank line (a gap of more than `gap` points down to the next line on the same page; a cell
// that runs on to the next page goes on) or before a list item.
function paras(ls, gap = 14) {
  const ps = [];
  let prev = null;
  for (const l of ls) {
    const t = l.t.trim();
    if (!t) continue;
    const item = ITEM.test(t) && !/-$/.test(prev?.t ?? "");
    const goesOn = item && prev && (/,$/.test(prev.t.trim()) || (/^\(\d/.test(t) && /[A-Za-z]$/.test(prev.t.trim()) && !/\b(?:and|or)$/.test(prev.t.trim())));
    if (goesOn && !(l.page === prev.page && l.y - prev.y > gap)) soft.push(`${prev.t.trim().slice(-40)} | ${t.slice(0, 40)}`);
    const brk = !prev || (l.page === prev.page && l.y - prev.y > gap) || (item && !goesOn);
    if (brk) ps.push(t);
    else ps[ps.length - 1] += (/-$/.test(prev.t) ? "" : " ") + t;
    prev = l;
  }
  return ps.map((p) => p.replace(/\s+/g, " ").replace(/^•\s*/, "• ").trim());
}

// ---- Sections 1.0 to 6.13 (pages 4 to 7) ----
const FOOT = /^Page \d+ of 176\s+4300B\.102, Version 10\.1$/;
const secs = [];
{
  let cur = null, prev = null;
  for (const p of pages.slice(3, 7)) {
    let ls = lines(p.words).filter((l) => !FOOT.test(l.t) && !/^Page \d+ of 176$|^4300B\.102, Version 10\.1$/.test(l.t));
    // Footnote 1 (page 6) and its mark are left out.
    const fn = ls.findIndex((l) => /^1 For guidance on SSPs/.test(l.t));
    if (fn >= 0) ls = ls.slice(0, fn);
    for (const l of ls) {
      if (/^7\.0 /.test(l.t)) { cur = null; break; }
      const m = /^(\d\.\d{1,2}) (.*)$/.exec(l.t);
      if (m && l.x < 80) {
        const top = /\.0$/.test(m[1]);
        cur = { id: m[1], title: top ? m[2] : "", lines: top ? [] : [{ ...l, page: p.page, t: m[2] }] };
        secs.push(cur); prev = null; continue;
      }
      if (!cur) continue;
      cur.lines.push({ ...l, page: p.page });
    }
  }
}
const footMark = (t) => t.replace(/\(SSP\)\.1$/, "(SSP).");
for (const s of secs) {
  s.text = paras(s.lines, 20).map((t) => footMark(t).replace(/^•\s+/, "• ")).join("\n");
  if (s.title) s.title = s.title.trim();
}
const wantSecs = ["1.0", "2.0", "3.0", "4.0", "5.0", "6.0", "6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8", "6.10", "6.11", "6.12", "6.13"];
if (secs.map((s) => s.id).join() !== wantSecs.join()) problems.push(`sections: ${secs.map((s) => s.id).join(", ")}`);

// ---- Ruling lines of a page ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "4300b-"));
function rules(n) {
  const f = path.join(tmp, `p${n}.svg`);
  execFileSync("pdftocairo", ["-svg", "-f", String(n), "-l", String(n), pdf, f]);
  const svg = fs.readFileSync(f, "utf8");
  const H = [], V = [];
  for (const m of svg.slice(svg.indexOf("</defs>")).matchAll(/<path fill-rule="nonzero" fill="rgb\(0%, 0%, 0%\)" fill-opacity="1" d="([^"]+)"/g)) {
    const nums = m[1].match(/-?[\d.]+/g).map(Number), xs = nums.filter((_, k) => k % 2 === 0), ys = nums.filter((_, k) => k % 2 === 1);
    const x = Math.min(...xs), x2 = Math.max(...xs), y = Math.min(...ys), y2 = Math.max(...ys);
    if (y2 - y < 2 && x2 - x > 20) H.push({ y, x, x2 });
    else if (x2 - x < 2 && y2 - y > 5) V.push(x);
  }
  return { H, V };
}

// ---- The control table (section 7.0, pages 8 to 168) ----
const FAMILIES = [["AC", "Access Control"], ["AT", "Awareness and Training"], ["AU", "Audit and Accountability"], ["CA", "Security Assessment and Authorization"], ["CM", "Configuration Management"], ["CP", "Contingency Planning"], ["IA", "Identification and Authentication"], ["IR", "Incident Response"], ["MA", "Maintenance"], ["MP", "Media Protection"], ["PE", "Physical and Environmental Protection"], ["PL", "Planning"], ["PS", "Personnel Security"], ["RA", "Risk Assessment"], ["SA", "System and Services Acquisition"], ["SC", "System and Communications Protection"], ["SI", "System and Information Integrity"], ["PM", "Program Management"], ["Privacy Controls", "Privacy Controls"]];
// Column edges (points from the left): ID, title, the nine C/I/A × H/M/L columns, control text, guidance.
const EDGES = [36, 86.4, 190, 208, 226, 244, 262, 280, 298, 316, 334, 352];
const PRIVACY = ["AP", "AR", "DI", "DM", "IP", "SE", "TR", "UL"];
const OBJ = ["C", "I", "A"], LVL = ["H", "M", "L"];
const ID = /^([A-Z]{2})-\d{1,2}(?:\(\d{1,2}\))?$/;
const fams = [], ctrls = [];
let fam = null, row = null, end = false, order = null;
for (const p of pages.slice(7)) {
  if (end) break;
  const ls = lines(p.words);
  if (ls.some((l) => /^8\.0 Abbreviations & Acronyms$/.test(l.t))) { end = true; break; }
  const content = ls.filter((l) => !/^\d{1,3}$/.test(l.t) && !FOOT.test(l.t));
  // A family's title page: the family's name and letters alone.
  const fm = content.length === 1 && (/^(.+) \(([A-Z]{2})\)$/.exec(content[0].t) ?? (content[0].t === "Privacy Controls" && [, "Privacy Controls", "Privacy Controls"]));
  if (fm) { fam = { id: fm[2], title: fm[1] }; fams.push(fam); row = null; continue; }
  const { H, V } = rules(p.page);
  H.push(...(dashRules[p.page] ?? []));
  if (!V.some((x) => Math.abs(x - 86.4) < 1.2)) { if (content.length && !/^DHS National Security Systems:/.test(content[0].t)) problems.push(`Page ${p.page}: not a table page: ${content[0].t}`); continue; }
  if (!fam) { problems.push(`Page ${p.page}: table before a family page`); continue; }
  // Column edges: the fixed ones (ID, title, the nine impact columns, the control text's left edge), then the
  // control text's right edge and the guidance column's, which move from page to page.
  const vs = [...V].sort((a, b) => a - b).filter((x, k, a) => !k || x - a[k - 1] > 2);
  for (const e of EDGES) if (!vs.some((x) => Math.abs(x - e) < 1.2) && !(p.page >= 128 && p.page <= 132 && e > 190)) problems.push(`Page ${p.page}: no column rule at ${e}.`);
  const edges = [...EDGES, ...vs.filter((x) => x > 360)];
  // (Pages 128 to 132 draw the impact cells shaded, as glyphs, and without their column rules; the edges are the same.)
  if (edges.length !== 14) { problems.push(`Page ${p.page}: column rules ${vs.join(", ")}`); continue; }
  // The header (not on every page): its H/M/L letters give the impact columns' order (the privacy pages print L M H).
  const hml = ls.find((l) => /^(?:[HML] ){8}[HML]\b/.test(l.t));
  if (hml) {
    const ws = hml.words.filter((w) => /^[HML]$/.test(w.t) && w.x > 190 && w.x2 < 352);
    if (ws.length !== 9) problems.push(`Page ${p.page}: impact header ${hml.t}`);
    order = ws.map((w) => w.t);
  }
  const top = hml ? hml.y + 5 : 0;
  const ys = [...new Set(H.filter((r) => r.x <= 40 && r.x2 >= 80 && r.y > top).map((r) => Math.round(r.y * 10) / 10))].sort((a, b) => a - b);
  if (ys.length < 2) { problems.push(`Page ${p.page}: fewer than two row rules`); continue; }
  // A word's top can sit a little above the rule over its row (bold italics), so rows are placed by a point 4 below it.
  const words = p.words.filter((w) => w.y + 4 > ys[0] && w.y + 4 < ys.at(-1));
  for (const w of words) if (!edges.some((e, k) => k < edges.length - 1 && w.x >= e - 0.5 && w.x2 <= edges[k + 1] + 0.5)) problems.push(`Page ${p.page}: "${w.t}" crosses a column rule.`);
  const left = p.words.filter((w) => w.y > top && (w.y + 4 >= ys.at(-1) || w.y + 4 <= ys[0]) && w.t !== String(p.page));
  if (left.length) problems.push(`Page ${p.page}: words outside the table's rows: ${left.map((w) => w.t).join(" ")}`);
  for (let k = 0; k + 1 < ys.length; k++) {
    const band = words.filter((w) => w.y + 4 >= ys[k] && w.y + 4 < ys[k + 1]);
    if (!band.length) continue;
    const col = (a, b) => band.filter((w) => w.x >= edges[a] - 0.5 && w.x2 <= edges[b] + 0.5);
    const idLines = lines(col(0, 1));
    const idAt = idLines.findIndex((l) => ID.test(l.t));
    if (idAt >= 0) {
      const id = idLines[idAt].t;
      if (fam.id === "Privacy Controls" ? !PRIVACY.includes(ID.exec(id)[1]) : ID.exec(id)[1] !== fam.id) problems.push(`Page ${p.page}: ${id} under family ${fam.id}`);
      row = { id, fam: fam.id, page: p.page, idLines: [], title: [], marks: new Set(), text: [], guide: [] };
      ctrls.push(row);
      if (idAt > 0) problems.push(`Page ${p.page}: text above ${id} in the ID column: ${idLines.slice(0, idAt).map((l) => l.t).join(" ")}`);
      row.idLines.push(...idLines.slice(idAt + 1));
    } else {
      if (!row) { problems.push(`Page ${p.page}: a row with no ID: ${lines(band).map((l) => l.t).join(" / ").slice(0, 120)}`); continue; }
      row.idLines.push(...idLines);
    }
    row.title.push(...lines(col(1, 2)));
    for (const w of col(2, 11)) {
      const c = edges.findIndex((e, j) => j >= 2 && j < 11 && w.x >= e - 0.5 && w.x2 <= edges[j + 1] + 0.5);
      if (w.t !== "X") problems.push(`Page ${p.page}: "${w.t}" in an impact column of ${row.id}`);
      row.marks.add(OBJ[Math.floor((c - 2) / 3)] + order[c - 2]);
    }
    row.text.push(...lines(col(11, 12)).map((l) => ({ ...l, page: p.page })));
    row.guide.push(...lines(col(12, 13)).map((l) => ({ ...l, page: p.page })));
  }
}
fs.rmSync(tmp, { recursive: true, force: true });

if (fams.map((f) => `${f.id} ${f.title}`).join("\n") !== FAMILIES.map(([a, b]) => `${a} ${b}`).join("\n")) problems.push(`families: ${fams.map((f) => f.id).join(", ")}`);
const seen = new Set();
for (const r of ctrls) {
  if (seen.has(r.id)) problems.push(`${r.id} twice`);
  seen.add(r.id);
  r.titleText = r.title.map((l) => l.t).join(" ").replace(/\s+/g, " ").trim();
  r.body = paras(r.text);
  r.csf = paras(r.idLines.map((l, k) => ({ ...l, page: 0, y: k })))
    .join(" ").replace(/\s+(?=(?:Identify|Protect|Detect|Respond|Recover) Function)/g, "\n");
  r.guideText = paras(r.guide);
  if (!r.titleText) problems.push(`${r.id}: no title`);
  if (!r.body.length) problems.push(`${r.id}: no control text`);
}

const famRows = fams.map((f) => ({ id: f.id, parent: "", title: f.title, text: "", type: "Domain" }));
const rows = [
  ...secs.filter((s) => s.id !== "6.0" || true).map((s) => ({
    id: s.id,
    parent: /^6\.(?!0$)/.test(s.id) ? "6.0" : "",
    title: s.title,
    text: s.text,
    type: s.id === "6.0" ? "Domain" : "Requirement",
  })),
];
for (const f of famRows) {
  rows.push(f);
    // (The privacy families have one title page, "Privacy Controls", which is their heading.)
  for (const r of ctrls.filter((c) => c.fam === f.id)) {
    const alloc = OBJ.map((o) => [o, LVL.filter((v) => r.marks.has(o + v))]).filter(([, l]) => l.length).map(([o, l]) => `${o}: ${l.join(", ")}`).join("; ");
    const text = [...r.body, ...(r.csf ? [r.csf] : []), ...(r.guideText.length ? ["Supplemental Policy Guidance:", ...r.guideText] : []), ...(alloc ? [alloc] : [])].join("\n");
    rows.push({ id: r.id, parent: f.id, title: r.titleText, text, type: "Requirement" });
  }
}
if (ctrls.length !== 536) problems.push(`${ctrls.length} controls, expected 536`);
if (process.argv.includes("--soft")) console.log(soft.join("\n"));
if (process.argv.includes("--dump")) { for (const r of rows) console.log(`=== ${r.id} | ${r.title}\n${r.text}`); }
if (problems.length) { console.error(problems.slice(0, 60).join("\n") + (problems.length > 60 ? `\n… ${problems.length - 60} more` : "")); process.exit(1); }
const file = path.join(out, "dhs-4300b-102-v10.1.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.length} rows, ${ctrls.length} controls in ${fams.length} families.`);
