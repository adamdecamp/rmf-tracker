// Rebuilds the bundled DoD Cloud Computing SRG profile in data/profiles from DISA's Cloud Service Provider SRG PDF:
//   node scripts/convert-dod-cc-srg.mjs U_Cloud_Service_Provider_V1R7_SRG.pdf data/profiles
// The source is DISA's "Cloud Service Provider (CSP) Security Requirements Guide (SRG)", Version 1, Release 7 (30 June
// 2026), UNCLASSIFIED, from the Cloud Computing SRG package (U_Cloud_Computing_Y26M06_SRG.zip) on DoD Cyber Exchange.
// dl.dod.cyber.mil refuses downloads from the cloud environment this was built in, so the user supplied the package.
// It is read with poppler's pdftotext -layout, one line at a time, with the page heads, feet and markings left out.
// The profile has Sections 1 to 6 by their printed numbers (5.2.1, 5.2.1.1): a section with sections under it is a
// heading, one with none a requirement, each holding its own text, a line per paragraph and per bullet. A table's lines
// that pdftotext keeps on one line per row are kept as lines with the spacing collapsed; the bodies of Tables 1-1, 3-1,
// 4-1, 4-2 and 5-1 to 5-4 (multi-line cells pdftotext can't keep apart) are left out, their captions kept. Then Appendix D's Table D-1, FedRAMP+
// Additions/Adjustments to Parameter Values, under a heading D-1: one requirement per control as printed (AC-7,
// SC-18 (2)), its text the Parameter Values cell, then "Impact Level:" and its cell.
// Appendices A to C (references, glossary, roles) and the front matter are left out.
// Checks: the first page names V1R7 of 30 June 2026; section numbers run in order (each one a sub-section, the next
// sibling or a later ancestor's sibling of the one before); every letter and digit of the included lines lands in the
// profile; every Table D-1 row has an Impact Level cell; the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 187, requirements: 148 };
// The tables in Sections 1 to 6, whose bodies are left out (their captions are kept as lines).
const TABLES = ["1-1", "3-1", "4-1", "4-2", "5-1", "5-2", "5-3", "5-4"];
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-dod-cc-srg.mjs <CSP SRG V1R7 PDF> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8").replace(/ /g, " ");
const problems = [];
const head = raw.slice(0, 2000).replace(/\s+/g, " ");
if (!/CLOUD SERVICE PROVIDER \(CSP\) SECURITY REQUIREMENTS GUIDE \(SRG\) Version 1, Release 7 30 June 2026/.test(head)) problems.push("This isn't the CSP SRG V1R7 of 30 June 2026.");
const FURNITURE = [/^UNCLASSIFIED$/, /^Cloud Service Provider SRG, V1R7\s+DISA$/, /^30 June 2026\s+Developed by DISA for the DoW$/, /^\d{1,3}$/, /^[ivx]+$/];
// Page heads and feet become a page-break mark ("\f"), so a paragraph cut by a page break can be joined again.
const L = raw.replace(/\f/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).map((l) => (FURNITURE.some((re) => re.test(l.trim())) ? "\f" : l));
const find = (re, from = 0) => L.findIndex((l, i) => i >= from && re.test(l));
// The body starts at the second "1. INTRODUCTION" (the first is in the table of contents, with dot leaders).
const from = find(/^1\.\s+INTRODUCTION$/), appA = find(/^APPENDIX A\. REFERENCE AND RESOURCES$/, from);
const appD = find(/^APPENDIX D\. FEDRAMP\+ SECURITY CONTROLS AND PARAMETER VALUES$/, appA);
if ([from, appA, appD].some((x) => x < 0)) { console.error("Sections 1 to 6 and Appendix D weren't found."); process.exit(1); }

const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
let want = "", got = "";
const rows = [], byId = new Map();
// Sections 1 to 6.
// "4.    RISK ASSESSMENTS AND AUTHORIZATION" (a section: number, period, capitals) or "5.2.1     Legal Jurisdiction".
const HEAD = /^(?:(\d+)\.\s+(?=[A-Z][A-Z ,/&()-]+$)|(\d+(?:\.\d+)+)\s+(?=[A-Z]))(\S.*)$/;
let path_ = [], cur = null, para = false, broke = false, inTable = null, blankBefore = false;
const skipped = [];
const nextOk = (p) => {
  if (!path_.length) return p.length === 1 && p[0] === 1;
  for (let d = path_.length; d >= 1; d--) if (p.length === d && p.slice(0, d - 1).every((v, i) => v === path_[i]) && p[d - 1] === path_[d - 1] + 1) return true;
  return p.length === path_.length + 1 && p.slice(0, -1).every((v, i) => v === path_[i]) && p.at(-1) === 1;
};
const addText = (row, l) => {
  const t = l.trim();
  // A table line (columns set apart by three or more spaces) or a bullet is a line of its own.
  const table = /\S {3,}\S/.test(t) && !/^[•▪o-]\s/.test(t);
  // "o" bullets (a second level, indented under "•") are bullets too.
  const line = t.replace(/\s{2,}/g, " ").replace(/^([•▪])\s*/, "$1 ").replace(/^o\s+(?=\S)/, "o ");
  const prev = row.lines.at(-1);
  if (prev === undefined || para || table || row.table || /^[•▪]/.test(line) || (/^\s/.test(l) && /^o /.test(line))) row.lines.push(line);
  else row.lines[row.lines.length - 1] = /\S-$/.test(prev) && /^[a-z]/.test(line) ? prev + line : `${prev} ${line}`;
  row.table = table; para = false;
};
for (let k = from; k < appA; k++) {
  const l = L[k];
  if (l === "\f") { broke = true; continue; }
  // A table: its caption is kept as a line; its body, which pdftotext can't keep in its columns, is left out, up to the
  // first unindented line after a blank one.
  if (inTable) {
    const hh = !/^\s/.test(l) && HEAD.exec(l), hp = hh && (hh[1] ?? hh[2]).split(".").map(Number);
    if ((hp && nextOk(hp)) || /^\s+Table \d+-\d+: /.test(l) || (l.trim() && !/^\s/.test(l) && blankBefore && !/\S {3,}\S/.test(l))) { inTable = null; }
    else { if (l.trim()) skipped[skipped.length - 1].lines++; blankBefore = !l.trim(); continue; }
  }
  if (/^\s+Table \d+-\d+: /.test(l) && !/\.{4}/.test(l)) {
    inTable = l.trim(); skipped.push({ table: inTable, lines: 0 }); blankBefore = false;
    want += l.trim(); if (cur) { cur.lines.push(l.trim()); para = true; } continue;
  }
  if (!l.trim()) { para = true; continue; }
  // After a page break, a line goes on with the paragraph before unless that one ended a sentence.
  if (broke && para && cur?.lines.length && !/[.:;?!)”"]$/.test(cur.lines.at(-1))) para = false;
  broke = false;
  want += l.trim();
  const h = !/^\s/.test(l) && HEAD.exec(l);
  if (h) h.splice(1, 2, h[1] ?? h[2]);
  const p = h ? h[1].split(".").map(Number) : null;
  if (h && nextOk(p) && !/ {3,}\S+ {3,}/.test(h[2])) {
    path_ = p;
    const id = p.join("."), parent = p.slice(0, -1).join(".");
    let title = h[2].trim();
    cur = { id, parent, title: /^[A-Z ,/&()-]+$/.test(title) ? title.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, s, c) => s + c.toUpperCase()).replace(/\b(And|Of|For|The|A|To|In|On|With|Or)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase()).replace(/\bSrgs\b/, "SRGs").replace(/\b(Srg|Stigs?|Csp|Cso|Dow|Pki|Nato|Dib|Cs\/Ia|Dodin|Uam|Poa&ms)\b/gi, (w) => w.toUpperCase()) : title, lines: [], type: "Requirement" };
    if (parent) { if (!byId.has(parent)) problems.push(`${id}: no section ${parent}.`); else byId.get(parent).type = "Domain"; }
    rows.push(cur); byId.set(id, cur); para = false;
    continue;
  }
  if (h && p.length > 1 && !nextOk(p)) problems.push(`Line ${k}: "${l.trim().slice(0, 50)}" looks like a section heading out of order.`);
  if (!cur) { problems.push(`Text before Section 1: ${l.trim()}`); continue; }
  addText(cur, l);
}
// Appendix D, Table D-1.
const t0 = find(/^\s+Table D-1: FedRAMP\+ Additions\/Adjustments to Parameter Values for FedRAMP\+$/, appD);
const hdr = find(/^\s+Control\s+Parameter Values\s+Impact Level$/, t0);
if (t0 < 0 || hdr < 0) problems.push("Table D-1 wasn't found.");
else {
  // The heading takes the table's caption (two lines) as its title.
  const caption = `${L[t0].trim()} ${L[t0 + 1].trim()}`;
  const dom = { id: "D-1", parent: "", title: caption.replace(/^Table D-1: /, ""), lines: [], type: "Domain" };
  rows.push(dom);
  let row = null, ilCol = 0;
  for (let k = hdr; k < L.length; k++) {
    const l = L[k];
    if (!l.trim() || l === "\f") continue;
    if (/^\s+Control\s+Parameter Values\s+Impact Level$/.test(l)) { ilCol = l.indexOf("Impact Level") - 4; continue; }
    const id = /^\s{0,3}([A-Z]{2}-\d+(?: ?\(\d+\))?)(?=\s|$)/.exec(l);
    const il = l.length > ilCol ? l.slice(ilCol).trim() : "";
    const body = l.slice(id ? id.index + id[0].length : 0, ilCol).trim();
    if (id) {
      row = { id: id[1], parent: "D-1", title: "", params: [], il: [], type: "Requirement" };
      rows.push(row);
    } else if (!row) { problems.push(`Table D-1: text before the first control: ${l.trim()}`); continue; }
    row.raw = (row.raw ?? "") + l.trim();
    if (body) row.params.push(body);
    if (il) row.il.push(il);
  }
}
for (const r of rows) {
  if (r.params) {
    if (!r.il.length) problems.push(`${r.id}: no Impact Level.`);
    const ps = [];
    for (const p of r.params) {
      const prev = ps.at(-1);
      // A line that starts a parameter ("SA-9 (5)-2 […]") or follows a finished sentence starts a line.
      if (prev === undefined || /^SA-9 \(5\)-\d/.test(p) || (/[.:\]]$/.test(prev) && /^[A-Z]/.test(p))) ps.push(p);
      else ps[ps.length - 1] = /\S-$/.test(prev) && /^[a-z]/.test(p) ? prev + p : `${prev} ${p}`;
    }
    r.text = [...ps, `Impact Level: ${r.il.join(" ")}`].join("\n");
    // Table D-1's text, row by row: the same letters and digits as the row's lines (the Impact Level cells moved last).
    const sorted = (x) => [...an(x)].sort().join("");
    if (sorted(r.raw) !== sorted(r.id + ps.join("") + r.il.join(""))) problems.push(`${r.id}: text check failed.`);
  } else {
    r.text = r.lines.join("\n");
    if (r.id !== "D-1") got += an(r.id + r.title + r.text);
  }
}
if (an(got) !== an(want)) {
  const a = an(got), b = an(want);
  let i = 0; while (a[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: "${a.slice(i, i + 60)}" vs "${b.slice(i, i + 60)}".`);
}
if (skipped.map((x) => x.table.slice(6, 9)).join() !== TABLES.join()) problems.push(`Tables left out: ${skipped.map((x) => x.table).join("; ")}.`);
const n = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || n !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${n} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "dod-cc-srg-csp-v1r7.csv"), csv(rows));
console.log(`dod-cc-srg-csp-v1r7.csv: ${rows.length} rows, ${n} requirements.`);
