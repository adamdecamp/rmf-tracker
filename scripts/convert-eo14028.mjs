// Rebuilds the bundled Executive Order 14028 profile in data/profiles from the Federal Register's XML:
//   node scripts/convert-eo14028.mjs FR-2021-05-17.xml data/profiles
// FR-2021-05-17.xml is the Federal Register issue of May 17, 2021 (86 FR 26633) from govinfo:
// https://www.govinfo.gov/content/pkg/FR-2021-05-17/xml/FR-2021-05-17.xml. The order is the <PRESDOCU> in it whose
// <EXECORDR> is "Executive Order 14028 of May 12, 2021"; its paragraphs are <FP> elements, each section opening with
// "Sec. 2. Removing Barriers to Sharing Threat Information." and its paragraphs numbered (a) → (i) → (A). The
// Federal Register marks the level by indent: a plain <P>/<FP> is (a), SOURCE="FP1" is (i) and SOURCE="P1" is (A).
// That is what places a paragraph, since "(i)" after "(h)" could be either; each level's letters or numerals must
// run in order.
// The profile is Sections 1 to 9 and 11 under their numbers: each section is a heading over its paragraphs, a
// paragraph with sub-paragraphs is a heading, and a paragraph with none (Sec. 3(b)(i)) is a requirement. Section 1
// (Policy), which has no numbered paragraphs, is a requirement itself. Section 10 (Definitions) is left out.
// Checks: the XML is the order as published, each section is present and in order, every letter and digit of every
// paragraph lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { strip, csv } from "./ecfr-text.mjs";

const COUNTS = { sections: 10, rows: 155, requirements: 132 };
const SKIP = new Set([10]);
const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node scripts/convert-eo14028.mjs <FR-2021-05-17.xml> <output folder>"); process.exit(1); }
const xml = fs.readFileSync(file, "utf8");
const problems = [];
const doc = [...xml.matchAll(/<PRESDOCU>[\s\S]*?<\/PRESDOCU>/g)].map((m) => m[0]).find((d) => /<EXECORDR>Executive Order 14028 of May 12, 2021<\/EXECORDR>/.test(d));
if (!doc || !/<HD SOURCE="HED">Improving the Nation's Cybersecurity<\/HD>/.test(doc) || !/<PRTPAGE P="26633"\/>/.test(doc)) { console.error("Executive Order 14028 (86 FR 26633) not found."); process.exit(1); }

// The order's paragraphs, from the first section to the signature. Italics (<E T="03">) are kept as plain text.
const body = doc.slice(doc.indexOf("<FP>"), doc.indexOf("<PSIG>"));
const LEVEL = { "": 0, FP1: 1, P1: 2 };
const els = [...body.replace(/<PRTPAGE[^>]*\/>/g, "").matchAll(/<(FP|P)(?:\s+SOURCE="(\w+)")?>([\s\S]*?)<\/\1>/g)].map((m) => ({ level: LEVEL[m[2] ?? ""], h: m[3] }));
if (els.some((e) => e.level === undefined)) problems.push("Unknown paragraph style.");
const preamble = strip(els.shift()?.h ?? "");
if (!/^By the authority vested in me as President/.test(preamble)) problems.push("The preamble isn't first.");
const HEAD = /^\s*<E T="04">\s*(?:Section|Sec\.)\s*(\d+)\s*<\/E>\s*\.\s*<E T="03">([^<]*)<\/E>/;
const secs = [];
for (const { level, h: el } of els) {
  const h = HEAD.exec(el);
  if (h) {
    const n = Number(h[1]);
    if (n !== secs.length + 1) problems.push(`Section ${n} follows ${secs.length}.`);
    secs.push({ num: n, n: `Sec. ${n}`, head: `${n} ${h[2].trim()}`, els: [] });
    const rest = el.slice(h[0].length);
    if (strip(rest)) secs.at(-1).els.push({ level, t: strip(rest) });
  } else if (!secs.length) problems.push(`Text before Section 1: ${strip(el).slice(0, 60)}`);
  else secs.at(-1).els.push({ level, t: strip(el) });
}
if (secs.length !== 11) problems.push(`${secs.length} sections, not 11.`);

// Each level's designators in order: (a) (b) …, (i) (ii) …, (A) (B) ….
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
const SEQ = [[..."abcdefghijklmnopqrstuvwxyz"], ROMAN, [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]];
const rows = [];
let got = "", want = "";
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
for (const sec of secs) {
  want += sec.head;
  for (const e of sec.els) want += e.t;
  if (SKIP.has(sec.num)) { got = want; continue; }
  const title = sec.head.replace(/^\d+ /, "").replace(/\.$/, "");
  const secRow = { id: sec.n, parent: "", title, text: "", type: "Requirement" };
  rows.push(secRow);
  got += `${sec.num} ${title}`;
  const stack = []; // the open paragraph at each level: { v, row }
  const intro = [];
  for (const { level, t } of sec.els) {
    const m = /^\(([A-Za-z]+)\)\s*/.exec(t);
    const expect = SEQ[level][stack[level] ? SEQ[level].indexOf(stack[level].v) + 1 : 0];
    if (!m || m[1] !== expect) {
      // Text without a designator continues the paragraph before it (or the section's own text).
      if (m) { problems.push(`${sec.n}: (${m[1]}) where (${expect}) was expected.`); continue; }
      (stack.at(-1)?.row ? stack.at(-1).row.lines : intro).push(t);
      got += t;
      continue;
    }
    if (level > stack.length) { problems.push(`${sec.n}: (${m[1]}) skips a level.`); continue; }
    stack.length = level;
    const parent = level ? stack[level - 1].row : null;
    const id = `${sec.n}${[...stack.map((x) => x.v), m[1]].map((v) => `(${v})`).join("")}`;
    const row = { id, parent: parent ? parent.id : sec.n, title: "", lines: [t.slice(m[0].length)], type: "Requirement" };
    if (parent) parent.type = "Domain"; else secRow.type = "Domain";
    rows.push(row);
    stack.push({ v: m[1], row });
    got += m[1] + t.slice(m[0].length);
  }
  secRow.text = intro.join("\n");
}
for (const r of rows) if (r.lines) { r.text = r.lines.join("\n"); delete r.lines; }
if (an(got) !== an(want)) {
  const a = an(got), b = an(want);
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${a.slice(i, i + 60)}" vs order "${b.slice(i, i + 60)}".`);
}
const ids = new Set();
for (const r of rows) { if (ids.has(r.id)) problems.push(`Duplicate ID ${r.id}.`); ids.add(r.id); }
const top = rows.filter((r) => !r.parent).length, reqs = rows.filter((r) => r.type === "Requirement").length;
if (top !== COUNTS.sections || rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${top} sections, ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.sections}, ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "eo-14028.csv"), csv(rows));
console.log(`eo-14028.csv: ${top} sections, ${rows.length} rows, ${reqs} requirements.`);
