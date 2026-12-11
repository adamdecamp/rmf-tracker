// Rebuilds the bundled NRC MD 12.5 profile in data/profiles from the NRC's PDF of the directive and its handbook:
//   node scripts/convert-nrc-md-12-5.mjs ML25034A245.pdf data/profiles
// The PDF is ADAMS accession ML25034A245, "NRC Management Directive 12.5, Cybersecurity Program" (MD 12.5 and Directive
// Handbook 12.5, DT-20-11, approved October 1, 2020), as listed in the NRC's Volume 12 MD catalog. nrc.gov refuses
// downloads from the cloud environment this was built in, so the PDF was supplied by the user.
// It is read with poppler's pdftotext -layout (poppler-utils), one line at a time, with page heads and footers left out.
// The directive and the handbook both number their text I. → A. → 1. → (a) → (i). The profile keeps that numbering
// (III.A.1, I.A.1(c)(i)), with the handbook's prefixed "DH": directive Sections I to IX (X References is left out) and
// handbook Sections I to XI (Exhibit 1, abbreviations, is left out). A lettered or numbered item whose first line is a
// short heading in title case with no closing punctuation ("A. Executive Director for Operations (EDO)",
// "1. Definitions") takes it as its title. An item with items under it is a heading over them; one with none is a
// requirement. Text without a marker continues the open item whose text starts at or left of it, a line per paragraph
// and per bullet (•, —).
// Checks: each level's markers run in order, every letter and digit of those sections lands in the profile, and the
// counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 842, requirements: 658 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-nrc-md-12-5.mjs <MD 12.5 PDF> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8").replace(/ /g, " ");
const problems = [];
if (!/MD 12\.5\s+NRC CYBERSECURITY PROGRAM\s+DT-20-11/.test(raw) || !/DH 12\.5\s+NRC CYBERSECURITY PROGRAM\s+DT-20-11/.test(raw) || !/Date Approved:\s+October 1, 2020/.test(raw)) problems.push("This isn't MD 12.5 and DH 12.5 of October 1, 2020 (DT-20-11).");
const FURNITURE = [/^U\.S\. NUCLEAR REGULATORY COMMISSION (MANAGEMENT DIRECTIVE \(MD\)|DIRECTIVE HANDBOOK \(DH\))$/, /^For the latest version of any NRC directive or handbook, see the online MD Catalog\.\s+\d+$/,
  /^For updates or revisions to policies contained in this MD that were issued after the MD was signed,$/, /^please see the Yellow Announcement to Management Directive index \(YA-to-MD index\)\.$/,
  /^(MD|DH) 12\.5\s+NRC CYBERSECURITY PROGRAM\s+Date Approved: 10\/1\/2020$/];
const all = raw.replace(/\f/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => !FURNITURE.some((re) => re.test(l.trim())));
const find = (re, from = 0) => all.findIndex((l, i) => i >= from && re.test(l.trim()));
const mdFrom = find(/^I\. POLICY$/), mdTo = find(/^X\. REFERENCES$/, mdFrom);
const dhTitle = find(/^DH 12\.5\s+NRC CYBERSECURITY PROGRAM\s+DT-20-11$/, mdTo);
const dhFrom = find(/^I\. NRC CYBERSECURITY PROGRAM$/, find(/^EXHIBIT$/, dhTitle)), dhTo = find(/^Exhibit 1\s+Abbreviations$/, dhFrom);
if ([mdFrom, mdTo, dhTitle, dhFrom, dhTo].some((x) => x < 0)) { console.error("The directive's and handbook's sections weren't found."); process.exit(1); }
const PARTS = [{ prefix: "", lines: all.slice(mdFrom, mdTo), last: 9 }, { prefix: "DH ", lines: all.slice(dhFrom, dhTo), last: 11 }];

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const roman = ROMAN.map((r) => r.toLowerCase());
const UPPER = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"], LOWER = [..."abcdefghijklmnopqrstuvwxyz"];
const DIGITS = Array.from({ length: 40 }, (_, i) => String(i + 1));
// Levels below the section, outermost first.
const STYLES = [
  { seq: UPPER, re: /^([A-Z])\.\s+/, fmt: (v) => `.${v}` },
  { seq: DIGITS, re: /^(\d{1,2})\.\s+/, fmt: (v) => `.${v}` },
  { seq: LOWER, re: /^\(([a-z])\)\s+/, fmt: (v) => `(${v})` },
  { seq: roman, re: /^\(([ivx]+)\)\s+/, fmt: (v) => `(${v})` },
];
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const indent = (l) => l.length - l.trimStart().length;
const titleCase = (s) => { const w = s.split(/\s+/).filter((x) => /^[A-Za-z]{4,}/.test(x)); return w.length > 0 && w.filter((x) => /^[A-Z]/.test(x)).length / w.length >= 0.6; };
const rows = [];
let got = "", want = "";
for (const part of PARTS) {
  const L = part.lines;
  const byId = new Map();
  const item = (k) => {
    const t = L[k].trim();
    if (!t) return null;
    const sec = /^([IVX]+)\.\s+(.*)$/.exec(t);
    if (sec && indent(L[k]) <= 2 && ROMAN.includes(sec[1])) return { kind: "sec", v: sec[1], rest: sec[2] };
    const hits = STYLES.map((st, i) => ({ i, m: st.re.exec(t) })).filter((x) => x.m && STYLES[x.i].seq.includes(x.m[1]));
    return hits.length ? { kind: "item", hits, t } : null;
  };
  let sec = 0, secId = "";
  const stack = []; // { style, v, id, textCol, row }
  let cur = null, blank = false;
  const add = (id, parent, title, mark) => {
    const row = { id: part.prefix + id, parent: parent ? part.prefix + parent : "", title, lines: [], type: "Requirement", mark };
    if (parent) byId.get(row.parent).type = "Domain";
    if (byId.has(row.id)) problems.push(`Duplicate ${row.id}.`);
    rows.push(row); byId.set(row.id, row);
    return row;
  };
  const addText = (row, t, para) => {
    const prev = row.lines.at(-1);
    if (prev === undefined || (para && /[.:;?!)”"]$/.test(prev)) || /^[•—]/.test(t)) row.lines.push(t.replace(/^([•—])\s+/, "$1 "));
    else row.lines[row.lines.length - 1] = /\S-$/.test(prev) && /^[a-z]/.test(t) ? prev + t : `${prev} ${t}`;
  };
  for (let k = 0; k < L.length; k++) {
    const line = L[k], t = line.trim();
    if (!t) { blank = true; continue; }
    want += t;
    const mk = item(k);
    if (mk?.kind === "sec" && ROMAN.indexOf(mk.v) === sec) {
      sec++; secId = mk.v; stack.length = 0;
      let title = mk.rest;
      // "VII. FEDERAL INFORMATION SECURITY MODERNIZATION ACT (FISMA) AND" / "OTHER FEDERAL GUIDANCE".
      while (L[k + 1] && /^[A-Z][A-Z ()]+$/.test(L[k + 1].trim()) && /AND$/.test(title)) { title += ` ${L[++k].trim()}`; want += L[k].trim(); }
      cur = add(secId, "", title, secId);
      got += secId + title; blank = false; continue;
    }
    if (mk?.kind === "item" && sec) {
      let nextMk = null;
      for (let j = k + 1; j < L.length && !nextMk; j++) nextMk = item(j);
      const fits = mk.hits.filter(({ i, m }) => {
        const d = stack.findIndex((s) => s.style === i);
        if (d >= 0) return STYLES[i].seq.indexOf(m[1]) === STYLES[i].seq.indexOf(stack[d].v) + 1;
        return m[1] === STYLES[i].seq[0] && i > (stack.at(-1)?.style ?? -1);
      });
      // "(i)" is a numeral when "(ii)" comes next, and the letter after (h) otherwise.
      const pick = fits.length > 1 ? fits.find(({ i }) => (STYLES[i].seq === roman) === (nextMk?.kind === "item" && nextMk.hits.some((h) => h.m[1] === "ii"))) : fits[0];
      if (pick) {
        const d = stack.findIndex((s) => s.style === pick.i);
        stack.length = d >= 0 ? d : stack.length;
        const parentId = stack.length ? stack.at(-1).id : secId;
        const id = `${secId}${[...stack.map((s) => STYLES[s.style].fmt(s.v)), STYLES[pick.i].fmt(pick.m[1])].join("")}`;
        const textCol = indent(line) + pick.m[0].length;
        let first = t.slice(pick.m[0].length), title = "", used = [k];
        // A heading: its lines run at the text column up to a blank line or a line set at another indent.
        if (pick.i <= 1) {
          let h = first, j = k;
          while (L[j + 1]?.trim() && indent(L[j + 1]) === textCol && !item(j + 1) && !/[.:;,]$/.test(h)) { h += ` ${L[++j].trim()}`; }
          const ends = !L[j + 1]?.trim() || indent(L[j + 1]) !== textCol || item(j + 1);
          if (ends && h.length <= 120 && !/[.:;,]$/.test(h) && titleCase(h)) { title = h; for (let x = k + 1; x <= j; x++) want += L[x].trim(); k = j; }
        }
        cur = add(id, parentId, title, pick.m[1]);
        stack.push({ style: pick.i, v: pick.m[1], id, textCol, row: cur });
        if (!title) addText(cur, first, false);
        got += pick.m[1] + (title || first); blank = false; continue;
      }
    }
    if (!cur) { problems.push(`${part.prefix}text before Section I: ${t.slice(0, 60)}`); continue; }
    // Unmarked text goes to the innermost open item whose text starts at or left of it.
    const col = indent(line);
    const owner = [...stack].reverse().find((s) => s.textCol <= col + 1)?.row ?? (stack.length ? stack[0].row : cur);
    const target = stack.length ? owner : cur;
    addText(target, t, blank || target !== cur);
    got += t; blank = false;
  }
  if (sec !== part.last) problems.push(`${part.prefix || "MD "}ends at Section ${ROMAN[sec - 1]}, not ${ROMAN[part.last - 1]}.`);
}
for (const r of rows) r.text = r.lines.join("\n");
const marks = an(rows.map((r) => r.mark).join("")).length;
for (const r of rows) { delete r.lines; delete r.mark; }
// Every letter and digit of the sections, in the PDF's order, must be in the profile.
// (Unmarked text can belong to an item opened before the one above it, so this compares the reading order of what was
// read with what the PDF has, and the total letters and digits of the profile, markers included, with the PDF's.)
if (an(got) !== an(want)) { const a = an(got), b = an(want); let i = 0; while (a[i] === b[i]) i++; problems.push(`Text check failed at ${i}: "${a.slice(i, i + 50)}" vs "${b.slice(i, i + 50)}".`); }
const inProfile = an(rows.map((r) => r.title + r.text).join("")).length + marks, inPdf = an(want).length;
if (inProfile !== inPdf) problems.push(`The profile has ${inProfile} letters and digits; the sections have ${inPdf}.`);
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements})`);
if (problems.length) { console.error(problems.slice(0, 30).join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "nrc-md-12-5.csv"), csv(rows));
console.log(`nrc-md-12-5.csv: ${rows.length} rows, ${reqs} requirements.`);
