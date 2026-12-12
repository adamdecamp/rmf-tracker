// Rebuilds the bundled ED Cybersecurity Policy (ACSD-OCIO-004) profile in data/profiles from the Department of
// Education's PDF:
//   node scripts/convert-ed-acsd-ocio-004.mjs <acsd-ocio-004.pdf> data/profiles
// The PDF is Departmental Directive ACSD-OCIO-004, "Cybersecurity Policy", approved 04/12/2019, with the technical
// changes of 01/21/2022 and 01/12/2023 (renumbered under the new ACS numbering). Reads its words with
// scripts/pdf-words.mjs (poppler's pdftotext -bbox), leaving out the running header ("ACSD-OCIO-004  Page N
// (04/12/2019)"), the footnotes at the foot of page 3 and their marks (raised numbers) in the text, listed in MARKS.
//
// The profile is sections I to V as numbered in the directive. Sections I to IV (Purpose, Authorization, Applicability,
// Policy) are requirements holding their text, with their own lists (A., 1., the quoted FISMA and A-130 items) on lines
// of their own and Figure 1 by its caption only (the figure is an image). Section V (Responsibilities) is a heading;
// its lettered groups (V.A General Roles … V.E Privileged Users) and numbered roles (V.A.1 Federal Employees and
// Contractors (All Users) …) are headings titled as printed, and each role's lettered responsibilities a) b) … are its
// requirements (V.C.1.a). A role without a list (V.B.2 Deputy Secretary) is a requirement. Numbered and lettered
// sub-items under a responsibility ((1), (a)) stay in its text on lines of their own. Appendix A (authorities) is left
// out.
// Checks: the sections are the table of contents' I to V; groups run A, B, …, roles 1, 2, …, and responsibilities a), b),
// … in order; the footnote marks left out are the listed ones and the footnotes left out are numbered as the marks; no header
// text is left in.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-ed-acsd-ocio-004.mjs <acsd-ocio-004.pdf> <output folder>"); process.exit(1); }
const pages = pdfWords(pdf);
const lineText = (ws) => ws.map((w) => w.t).join(" ");
const all = pages.flatMap((p) => p.lines.map((l) => lineText(l.words))).join("\n");
if (!/DEPARTMENTAL DIRECTIVE ACSD-OCIO-004/.test(all) || !/01\/12\/2023/.test(all)) { console.error("This doesn't look like ACSD-OCIO-004 (as renumbered 01/12/2023)."); process.exit(1); }
const problems = [];
// Footnote marks: small raised numbers that pdftotext sets on lines of their own, just above the line they belong to.
// They must be these, after these words (in sections III and IV: "IT systems.¹", "defense-in-depth²", "least-privilege³").
const MARKS = [["systems.", "1"], ["defense-in-depth", "2"], ["least-privilege", "3"]];
const marks = [];

// ---- Table of contents ----
const toc = [];
for (const l of pages[1].lines) { const m = /^([IVX]+)\.\s+(.+?)\s*\.{4,}/.exec(lineText(l.words)); if (m) toc.push({ id: m[1], title: m[2] }); }

// ---- Body lines: from "I. Purpose" up to "Appendix A" ----
const body = [];
let started = false, done = false, notes = [];
for (const p of pages) {
  if (done) break;
  let inNotes = false;
  for (const [k, l] of p.lines.entries()) {
    const ws = l.words;
    const t = lineText(ws);
    if (/^ACSD-OCIO-004 Page \d+ \(04\/12\/2019\)$/.test(t)) continue;
    if (/^Appendix A: Authorities$/.test(t)) { done = true; break; }
    if (!started) { if (/^I\. Purpose$/.test(t)) started = true; else continue; }
    if (ws[0].sup && ws[0].x < 70) inNotes = true;
    if (inNotes) { if (ws[0].sup) notes.push(ws[0].t); continue; }
    const next = p.lines[k + 1];
    if (ws.length === 1 && /^\d$/.test(ws[0].t) && ws[0].y2 - ws[0].y < 12 && next && next.y2 - l.y2 > 3 && next.y2 - l.y2 < 8) {
      const before = next.words.filter((w) => w.x2 <= ws[0].x + 1).at(-1);
      marks.push([before?.t, ws[0].t]); continue;
    }
    body.push({ page: p.page, y: l.y2, x: ws[0].x, x2: ws.at(-1).x2, t: lineText(ws) });
  }
}
if (JSON.stringify(marks) !== JSON.stringify(MARKS)) problems.push(`Footnote marks left out: ${JSON.stringify(marks)}`);
if (notes.join() !== MARKS.map((m) => m[1]).join()) problems.push(`Footnotes left out: ${notes.join(",")}`);

// ---- Structure ----
const LET = "abcdefghijklmnopqrstuvwxyz";
const UP = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const rows = [];
let sec = null, group = null, role = null, resp = null, para = null, prev = null;
const add = (r) => { r.text = []; rows.push(r); return r; };
const target = () => resp ?? role ?? group ?? sec;
for (const b of body) {
  const roman = b.x < 70 && /^([IVX]+)\.\s+(\S.*)$/.exec(b.t);
  if (roman) {
    const want = toc[rows.filter((r) => !r.parent).length];
    if (!want || roman[1] !== want.id || roman[2] !== want.title) problems.push(`Section "${b.t}" isn't the contents' next (${want?.id} ${want?.title})`);
    sec = add({ id: roman[1], parent: "", title: roman[2], type: roman[1] === "V" ? "Domain" : "Requirement" });
    group = role = resp = para = null; prev = b; continue;
  }
  const inV = sec.id === "V";
  const g = inV && Math.abs(b.x - 93) < 4 && /^([A-Z])\.\s+(\S.*)$/.exec(b.t);
  if (g) {
    if (g[1] !== UP[rows.filter((r) => r.parent === "V").length]) problems.push(`V: group ${g[1]} out of order`);
    group = add({ id: `V.${g[1]}`, parent: "V", title: g[2], type: "Domain" });
    role = resp = para = null; prev = b; continue;
  }
  const n = inV && group && Math.abs(b.x - 129) < 4 && /^(\d+)\.\s+(\S.*)$/.exec(b.t);
  if (n) {
    if (Number(n[1]) !== rows.filter((r) => r.parent === group.id).length + 1) problems.push(`${group.id}: role ${n[1]} out of order`);
    role = add({ id: `${group.id}.${n[1]}`, parent: group.id, title: n[2], type: "Requirement" });
    resp = para = null; prev = b; continue;
  }
  const a = inV && role && Math.abs(b.x - 165) < 4 && /^([a-z])\)\s+(\S.*)$/.exec(b.t);
  if (a) {
    if (a[1] !== LET[rows.filter((r) => r.parent === role.id).length]) problems.push(`${role.id}: responsibility ${a[1]}) out of order`);
    role.type = "Domain";
    resp = add({ id: `${role.id}.${a[1]}`, parent: role.id, title: "", type: "Requirement" });
    para = [a[2]]; resp.text.push(para); prev = b; continue;
  }
  // A line at a responsibility's own marker column, after its list has begun, goes back to the role's text.
  if (inV && resp && b.x < 195) resp = null;
  const marker = /^(\(?[0-9a-zA-Z]{1,2}[.)]|•|§|Figure \d+ –)\s/.test(b.t);
  const gap = prev && prev.page === b.page && b.y - prev.y > 20;
  const shortEnd = prev && prev.x2 < 470 && /[.:;]$/.test(prev.t) && /^[A-Z]/.test(b.t);
  if (!para || marker || gap || shortEnd || !target().text.includes(para)) { para = [b.t]; target().text.push(para); }
  else para.push(b.t);
  prev = b;
}
if (rows.filter((r) => !r.parent).map((r) => r.id).join() !== toc.map((t) => t.id).join()) problems.push("Sections don't match the contents");

const join = (p) => p.reduce((s, l) => (/\S-$/.test(s) && !/^(and|or)\s/.test(l) ? s + l : s + " " + l));
const outRows = rows.map((r) => ({ id: r.id, parent: r.parent, title: r.title, text: r.text.map(join).join("\n"), type: r.type }));
for (const r of outRows) {
  if (/ACSD-OCIO-004 Page/.test(r.text)) problems.push(`${r.id}: header text left in`);
  if (r.type === "Requirement" && !r.text) problems.push(`${r.id}: requirement without text`);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const file = path.join(out, "ed-acsd-ocio-004.csv");
fs.writeFileSync(file, csv(outRows));
console.log(`Wrote ${file}: ${outRows.length} rows, ${outRows.filter((r) => r.type === "Requirement").length} requirements.`);
