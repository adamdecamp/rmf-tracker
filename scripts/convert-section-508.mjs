// Rebuilds the bundled Section 508 profile in data/profiles from the eCFR's XML of 36 CFR Part 1194:
//   node scripts/convert-section-508.mjs <file.xml> data/profiles
// Get the XML from the eCFR versioner API (it needs a compressed response):
//   curl --compressed -o <file.xml> "https://www.ecfr.gov/api/versioner/v1/full/<date>/title-36.xml?part=1194"
// The Revised 508 Standards are Appendix A (508 Chapters 1 and 2: application, administration and scoping) and
// Appendix C (Chapters 3 to 7: functional performance criteria and technical requirements) of the part. Appendix B
// (the Section 255 guidelines for telecommunications) and Appendix D (the original 2000 standards) are left out.
//
// The profile is the Standards' own numbering: each chapter ("508 Chapter 2", "Chapter 5") and each section (E205,
// 502) is a heading, and each numbered provision (E205.4, 502.3.1) is a requirement, under the provision it extends
// (502.3.1 under 502.3) or its section. A provision with sub-provisions is a heading too. A provision's italic
// heading is its title; exceptions and the paragraphs that follow a provision stay in its text, and a table is kept
// as text, one line per row. The definitions (E103) are left out.
// Checks: the XML is 36 CFR Part 1194, every provision's parent exists and its number continues the one before it,
// every letter and digit of every element used lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { strip, csv } from "./ecfr-text.mjs";

const COUNTS = { rows: 217, requirements: 143 };
const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node scripts/convert-section-508.mjs <file.xml> <output folder>"); process.exit(1); }
const xml = fs.readFileSync(file, "utf8");
const problems = [];
if (!/&quot;citation&quot;:&quot;36 CFR Part 1194&quot;|&amp;quot;citation&amp;quot;:&amp;quot;36 CFR Part 1194&amp;quot;/.test(xml)) problems.push("This doesn't look like 36 CFR Part 1194.");

const appendix = (n) => {
  const m = new RegExp(`<DIV9 N="Appendix ${n} to Part 1194"[^>]*>([\\s\\S]*?)</DIV9>`).exec(xml);
  if (!m) problems.push(`Appendix ${n} is missing.`);
  return m ? m[1] : "";
};

const rows = [], byId = new Map();
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "");
let srcLetters = "", outLetters = "";
const PROV = /^\s*(E?\d{3}(?:\.\d+)+)\s*/;

for (const ap of ["A", "C"]) {
  const body = appendix(ap);
  const els = [...body.matchAll(/<(HD1|P|FP|FP-2|DIV|HEAD|CITA|NOTE)(\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map((m) => ({ tag: m[1], xml: m[3] }));
  // Skip the table of contents: start at the second time the first chapter heading appears.
  const first = els.findIndex((e) => e.tag === "HD1" && /Chapter \d+:/.test(e.xml));
  const start = els.findIndex((e, i) => i > first && e.tag === "HD1" && strip(e.xml) === strip(els[first].xml));
  if (first < 0 || start < 0) { problems.push(`Appendix ${ap}: no chapters found.`); continue; }
  let chapter = null, section = null, cur = null, skip = false;
  for (const e of els.slice(start)) {
    if (e.tag === "HEAD" || e.tag === "CITA") continue;
    const t = strip(e.xml);
    if (e.tag === "HD1") {
      const ch = /^((?:508 )?Chapter \d+):\s*(.+)$/.exec(t);
      if (ch) { chapter = { id: ch[1], parent: "", title: ch[2], text: [], type: "Domain" }; rows.push(chapter); byId.set(chapter.id, chapter); section = cur = null; skip = false; srcLetters += an(t); outLetters += an(ch[1] + ch[2]); continue; }
      const sec = /^(E?\d{3})\s*[—\s]\s*(.+)$/.exec(t);
      if (!sec || !chapter) { problems.push(`Appendix ${ap}: unexpected heading "${t}"`); continue; }
      skip = sec[1] === "E103";
      if (skip) continue;
      section = { id: sec[1], parent: chapter.id, title: sec[2], text: [], type: "Domain" };
      rows.push(section); byId.set(section.id, section); cur = section;
      srcLetters += an(t); outLetters += an(sec[1] + sec[2]);
      continue;
    }
    if (skip) continue;
    if (!section) { if (t) problems.push(`Appendix ${ap}: text before the first section: "${t.slice(0, 60)}"`); continue; }
    if (e.tag === "DIV") {
      if (!/<TABLE/.test(e.xml)) { problems.push(`${cur.id}: a DIV that isn't a table`); continue; }
      const cap = /<CAPTION>([\s\S]*?)<\/CAPTION>/.exec(e.xml);
      const lines = [cap ? strip(cap[1]) : "", ...[...e.xml.matchAll(/<TR[^>]*>([\s\S]*?)<\/TR>/g)].map((r) => [...r[1].matchAll(/<T[HD][^>]*>([\s\S]*?)<\/T[HD]>/g)].map((c) => strip(c[1])).join(" | "))].filter((l) => l.replace(/[\s|]/g, ""));
      cur.text.push(...lines);
      srcLetters += an(strip(e.xml)); outLetters += an(lines.join(""));
      continue;
    }
    const m = PROV.exec(e.xml);
    if (m && (m[1].startsWith(section.id + ".") || m[1] === section.id)) {
      const id = m[1];
      let rest = e.xml.slice(m[0].length), title = "";
      const h = /^\s*<I>([\s\S]*?)<\/I>\s*/.exec(rest);
      if (h) { title = strip(h[1]).replace(/\.$/, ""); rest = rest.slice(h[0].length); }
      const parentId = id.split(".").slice(0, -1).join(".");
      const parent = byId.get(parentId);
      if (!parent) problems.push(`${id}: no ${parentId} before it.`);
      if (byId.has(id)) problems.push(`${id} appears twice.`);
      // Numbering continues: 502.3.2 follows 502.3.1 (or 502.3 for the first).
      const last = +id.split(".").pop(), sibs = rows.filter((r) => r.parent === parentId && r.id.split(".").length === id.split(".").length);
      if (last !== (sibs.length ? +sibs[sibs.length - 1].id.split(".").pop() + 1 : 1)) problems.push(`${id}: out of order after ${sibs.at(-1)?.id ?? parentId}.`);
      cur = { id, parent: parentId, title, text: [strip(rest)].filter(Boolean), type: "Requirement" };
      if (parent && parent !== section && parent !== chapter) parent.type = "Domain";
      rows.push(cur); byId.set(id, cur);
      srcLetters += an(strip(e.xml)); outLetters += an(id + title + strip(rest));
      continue;
    }
    if (m) problems.push(`${m[1]} is outside section ${section.id}.`);
    // Exceptions, advisories, lists and the like continue the provision before them.
    if (t) { cur.text.push(t); srcLetters += an(t); outLetters += an(t); }
  }
}
// A section with no provisions under it (none expected) would be a requirement.
for (const r of rows) if (r.type === "Domain" && r.id !== "" && !rows.some((c) => c.parent === r.id)) r.type = "Requirement";
if (srcLetters !== outLetters) problems.push("Some text didn't land in the profile.");
const out_ = rows.map((r) => ({ id: r.id, parent: r.parent, title: r.title, text: r.text.join("\n"), type: r.type }));
const reqs = out_.filter((r) => r.type === "Requirement").length;
if (COUNTS.rows && (out_.length !== COUNTS.rows || reqs !== COUNTS.requirements)) problems.push(`Expected ${COUNTS.rows} rows and ${COUNTS.requirements} requirements, got ${out_.length} and ${reqs}.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "section-508.csv"), csv(out_));
console.log(`section-508.csv: ${out_.length} rows, ${reqs} requirements`);
