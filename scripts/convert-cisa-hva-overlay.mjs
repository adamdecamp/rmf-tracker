// Rebuilds the bundled CISA High Value Asset Control Overlay profile in data/profiles from CISA's PDF:
//   node scripts/convert-cisa-hva-overlay.mjs <overlay.pdf> data/profiles
// The PDF is the "High Value Asset Control Overlay", Version 2.0, January 2021, from the Cybersecurity and
// Infrastructure Security Agency (111 pages; published at
// https://www.cisa.gov/sites/default/files/publications/HVA%20Control%20Overlay%20v2.0_0.pdf). Each page carries the
// footer "For Official Use Only – High Value Asset Control Overlay"; CISA posts the document publicly. Reads its words
// with scripts/pdf-words.mjs (poppler's pdftotext -bbox), leaving out the footer and the footnotes at the foot of a page
// with their marks.
//
// The profile is the overlay's controls: the "High Value Asset Controls" section and the "Enterprise Controls" section
// are headings (ID'd by their printed names, holding their introductions), and each control under them is a requirement, ID'd as printed with the
// space before an enhancement number taken out (the PDF prints both "AC-6(7)" and "AC-2 (2)"; the IDs are unique either
// way) and titled as Appendix 2 lists it (the body prints the titles in capitals). A control's text is its table, one
// field per line as printed: "Control Selection Rationale: …", "Control Direction: …" (with each "Item e" line on a line
// of its own as "Item e: …"), "Discussion: …", "Related Controls: …", "References: …" and "CSF Function Mapping: …".
// Paragraphs inside a field are lines of their own.
// Left out: the cover, contents, introduction, applicability, emerging technologies and summary sections, the
// family headings, Appendix 1 (acronyms), Appendix 2 (used as the list of controls), Appendix 3 (the CSF
// crosswalk, which repeats the controls' CSF Function Mapping) and the additional references.
// Checks: the cover names Version 2.0 of January 2021; the controls are Appendix 2's controls, in its order and under
// its two sections, and each body heading is Appendix 2's title in capitals (apart from the differences listed in
// TITLE_DIFFS); every control has its six fields; no footer or footnote text is left over.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-cisa-hva-overlay.mjs <overlay.pdf> data/profiles"); process.exit(1); }
const pages = pdfWords(pdf);
const problems = [];
const text = (ws) => ws.map((w) => w.t).join(" ").replace(/\s+/g, " ").trim();
const H = (l) => Math.max(...l.words.map((w) => w.y2 - w.y));
const cover = pages[0].lines.map((l) => text(l.words)).join(" ");
if (!/HIGH VALUE ASSET CONTROL OVERLAY Version 2\.0 January 2021/.test(cover)) { console.error("This doesn't look like the HVA Control Overlay, Version 2.0 (January 2021)."); process.exit(1); }
const FOOT = /^For Official Use Only – High Value Asset Control Overlay Page \d+ of 111$/;
const normId = (s) => s.replace(/\s+\(/, "(");

// ---- Lines of the body, footer and footnotes left out ----
const all = [];
let marks = 0;
for (const p of pages) {
  let ls = p.lines.map((l) => ({ page: p.page, x: l.words[0].x, y: l.y2, h: H(l), words: l.words }));
  ls = ls.filter((l) => !FOOT.test(text(l.words)));
  // Footnotes: from the first line in the lower half that starts with a raised number and is set small.
  const fn = ls.findIndex((l) => l.y > 400 && l.words[0].sup && l.h < 13.5);
  if (fn >= 0) ls = ls.slice(0, fn);
  for (const l of ls) {
    const n = l.words.length;
    l.words = l.words.filter((w) => !w.sup);
    marks += n - l.words.length;
    l.t = text(l.words);
  }
  all.push(...ls.filter((l) => l.t));
}

// ---- Appendix 2: the list of controls ----
const a2 = all.findIndex((l) => l.t === "Appendix 2: High Value Asset Controls");
const a3 = all.findIndex((l) => l.t === "Appendix 3: NIST Cybersecurity Framework Crosswalk");
const list = [];
{
  let sec = null;
  for (const l of all.slice(a2 + 1, a3)) {
    if (l.t === "High Value Asset Controls" || l.t === "Enterprise Controls") { sec = l.t; continue; }
    const m = /^([A-Z]{2}-\d+(?: ?\(\d+\))?) (.+)$/.exec(l.t);
    if (m && sec) list.push({ id: normId(m[1]), title: m[2], sec });
    else if (sec && list.length && !/\([A-Z]{2}\)$/.test(l.t) && l.x < 90 && !/^[A-Z]{2}-\d/.test(l.t)) list.at(-1).title += ` ${l.t}`; // a title on two lines
  }
}

// ---- The controls: from "High Value Asset Controls" to "Appendix 1: Acronym List" ----
const start = all.findIndex((l) => l.t === "High Value Asset Controls" && l.h > 17);
const end = all.findIndex((l) => l.t === "Appendix 1: Acronym List" && l.h > 17);
const LABELS = [["Control Selection Rationale", /^Control Selection\b/], ["Control Direction", /^Control Direction:?(?=\s|$)/], ["Discussion", /^Discussion\b/], ["Related Controls", /^Related Controls\b/], ["References", /^References\b/], ["CSF Function Mapping", /^CSF Function Mapping\b/]];
const ctrls = [];
let sec = null, cur = null, field = null, prev = null, repeats = 0, idFixes = 0, inIntro = false;
const intro = {};
for (const l of all.slice(start, end)) {
  if (l.h > 17 && (l.t === "High Value Asset Controls" || l.t === "Enterprise Controls")) { sec = l.t; cur = null; intro[sec] = []; inIntro = true; prev = null; continue; }
  if (l.h > 16 && /\([A-Z]{2}\)$/.test(l.t)) { cur = null; inIntro = false; continue; } // a family heading
  if (inIntro) { // the section's introduction, before its first family
    const ps = intro[sec];
    if (!ps.length || (prev && (l.page !== prev.page || l.y - prev.y > 18))) ps.push(l.t); else ps[ps.length - 1] += (/\S-$/.test(ps.at(-1)) ? "" : " ") + l.t;
    prev = l; continue;
  }
  const hm = l.h > 14.8 && l.x < 100 && /^([A-Z]{2}-\d+O?(?: ?\(\d+\))?) (.+)$/.exec(l.t.replace(/^PL-1O /, () => { idFixes++; return "PL-10 "; }));
  // A table that runs on to the next page repeats its heading there.
  if (hm && cur && normId(hm[1]) === cur.id && l.page !== prev?.page) { repeats++; cur.repeat = true; continue; }
  if (hm) { cur = { id: normId(hm[1]), heading: hm[2], sec, fields: {}, order: [] }; ctrls.push(cur); field = null; prev = null; continue; }
  if (cur && l.h > 14.8 && l.x < 100 && cur.repeat) { cur.repeat = false; continue; } // the repeated heading's second line
  if (cur && l.h > 14.8 && l.x < 100 && !field) { cur.heading += ` ${l.t}`; continue; } // a heading on two lines
  if (cur) cur.repeat = false;
  if (!cur) continue; // section introductions
  let t = l.t, brk = false;
  if (l.x < 100) {
    const lab = LABELS.find(([, re]) => re.test(t));
    if (lab) {
      field = lab[0]; t = t.replace(lab[1], "").replace(/^Mapping\b/, "").trim();
      if (cur.fields[field]) problems.push(`${cur.id}: ${field} twice`);
      cur.fields[field] = []; cur.order.push(field); prev = null;
      if (field === "Control Selection Rationale") { cur.waitRationale = true; }
      if (!t) continue;
      brk = true;
    } else if (cur.waitRationale && /^Rationale\b/.test(t)) { t = t.replace(/^Rationale\s*/, ""); cur.waitRationale = false; if (!t) continue; }
    else if (/^Mapping\b/.test(t) && field === "CSF Function Mapping") { t = t.replace(/^Mapping\s*/, ""); if (!t) continue; }
    else problems.push(`Page ${l.page}: "${t}" at the margin of ${cur.id}`);
  }
  if (!field) { problems.push(`Page ${l.page}: "${t}" before ${cur.id}'s first field`); continue; }
  const item = /^Item ([a-z0-9]{1,2}(?:\.\d+)?) (.*)$/.exec(t);
  if (item && l.x > 140 && l.x < 260) { t = `Item ${item[1]}: ${item[2]}`; brk = true; }
  const ps = cur.fields[field];
  if (!ps.length || brk || (prev && l.page === prev.page && l.y - prev.y > 18)) ps.push(t);
  else ps[ps.length - 1] += (/\S-$/.test(ps.at(-1)) ? "" : " ") + t;
  prev = l;
}

// ---- Checks and rows ----
// Appendix 2's title and the body's heading differ in these four, as printed; Appendix 2's title is kept.
const TITLE_DIFFS = ["CA-6(1)", "IR-4(10)", "SC-7(14)", "SR-5(2)"];
// SC-5(1) has no Control Direction row in the PDF.
const NO_FIELD = { "SC-5(1)": "Control Direction" };
// (The body puts AT before AU; Appendix 2 lists AU first. So the lists are compared sorted.)
const got = ctrls.map((c) => `${c.sec} | ${c.id}`).sort().join("\n"), want = list.map((c) => `${c.sec} | ${c.id}`).sort().join("\n");
if (new Set(ctrls.map((c) => c.id)).size !== ctrls.length) problems.push("an ID twice");
if (idFixes !== 1) problems.push(`${idFixes} ID fixes, expected 1 (PL-1O)`);
if (got !== want) {
  const g = got.split("\n"), w = want.split("\n");
  for (let k = 0; k < Math.max(g.length, w.length); k++) if (g[k] !== w[k]) { problems.push(`control ${k + 1}: body "${g[k]}", Appendix 2 "${w[k]}"`); break; }
}
const rows = [];
for (const s of ["High Value Asset Controls", "Enterprise Controls"]) {
  rows.push({ id: s, parent: "", title: s, text: (intro[s] ?? []).join("\n"), type: "Domain" });
  if (!intro[s]?.length) problems.push(`${s}: no introduction`);
  for (const c of ctrls.filter((c) => c.sec === s)) {
    const a = list.find((x) => x.id === c.id);
    const up = (x) => x.toUpperCase().replace(/\s+/g, " ").replace(/\s*\|\s*/g, " | ").replace(/\s*-\s*/g, "-");
    const title = a?.title ?? c.heading;
    if (a && (up(a.title) !== up(c.heading)) !== TITLE_DIFFS.includes(c.id)) problems.push(`${c.id}: Appendix 2 "${a.title}", body "${c.heading}"`);
    for (const [f] of LABELS) if (!c.fields[f]?.length !== (NO_FIELD[c.id] === f)) problems.push(`${c.id}: no ${f}`);
    const text = c.order.flatMap((f) => c.fields[f].map((p, k) => (k ? p : `${f}: ${p}`))).join("\n");
    if (/For Official Use Only|Page \d+ of 111/.test(text)) problems.push(`${c.id}: footer text`);
    rows.push({ id: c.id, parent: s, title, text, type: "Requirement" });
  }
}
if (process.argv.includes("--dump")) for (const r of rows) console.log(`=== ${r.id} | ${r.title}\n${r.text}`);
if (problems.length) { console.error(problems.slice(0, 50).join("\n")); process.exit(1); }
const file = path.join(out, "cisa-hva-overlay-v2.0.csv");
fs.writeFileSync(file, csv(rows));
console.log(`Wrote ${file}: ${rows.length} rows, ${ctrls.length} controls; ${marks} footnote marks left out, ${repeats} repeated headings.`);
