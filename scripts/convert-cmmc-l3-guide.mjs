// Builds data/frameworks/cmmc-l3-guide.json from DoD's "CMMC Assessment Guide – Level 3" (version 2.13, September 2024,
// DoD-CIO-00004), published by the DoD CIO at https://dodcio.defense.gov/CMMC/Documentation/:
//   pdftotext -layout AssessmentGuideL3.pdf l3.txt      (poppler)
//   node scripts/convert-cmmc-l3-guide.mjs l3.txt AssessmentGuideL3.pdf data/frameworks/cmmc-l3-guide.json
//
// For each of the 24 Level 3 requirements the guide gives the SP 800-172A assessment objectives (determination
// statements, including the organization-defined parameters as [ODP1] …) and potential assessment methods and objects,
// NIST's discussion from SP 800-172, and DoD's Further Discussion, examples and Potential Assessment Considerations. The
// bundled catalog (data/frameworks/frameworks.json, from 32 CFR 170) has the requirement text only, so Level 3
// assessments read their objectives from this file. Every requirement of the bundled Level 3 list must be found once,
// with the statement 32 CFR 170 gives (spacing and case aside), or the converter stops.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [, , txt, pdf, out] = process.argv;
if (!txt || !pdf || !out) { console.error("Usage: node scripts/convert-cmmc-l3-guide.mjs <pdftotext -layout output> <guide.pdf> <output.json>"); process.exit(1); }
const must = (c, what) => { if (!c) { console.error(`Stopped: ${what}`); process.exit(1); } };

const bundle = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "data", "frameworks", "frameworks.json"), "utf8"));
const l3 = new Map(bundle.cmmc.l3.map((r) => [r.id.toUpperCase(), r]));
must(l3.size === 24, "the bundled catalog has 24 Level 3 requirements");

// Body lines: no page footers ("CMMC Assessment Guide – Level 3  Version 2.13   15"), no running headers (the requirement's
// name, indented far right), no domain headings ("Access Control (AC)").
const raw = fs.readFileSync(txt, "utf8").replace(/\f/g, "\n").split("\n");
const lines = raw.filter((l) => !/^\s*CMMC Assessment Guide\s+[–-]\s+Level 3\s+\S?\s*Version\s+[\d.]+/.test(l) && !/^\s{20,}[A-Z]{2}\.L3-[\d.]+e\s+[–-]/.test(l) && !/^[A-Z][A-Za-z, ]+ \([A-Z]{2}\)\s*$/.test(l));
const version = (raw.join("\n").match(/Level 3\s+\S?\s*Version\s+([\d.]+)/) ?? [])[1];
must(version, "the guide's version");

// Names in mixed case, from the table of contents.
const names = new Map();
for (const l of raw) { const m = l.match(/^\s*([A-Z]{2}\.L3-[\d.]+e)\s+[–-]\s+(.+?)\s*\.{3,}\s*\d+\s*$/); if (m) names.set(m[1].toUpperCase(), m[2].trim().replace(/^./, (c) => c.toUpperCase())); }

const squash = (s) => s.replace(/\s+/g, " ").trim();
const norm = (s) => squash(s).toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^a-z0-9]+/g, "");
// Paragraphs of a block: a blank line ends one; a bullet starts one.
const paras = (ls) => {
  const out = []; let cur = [];
  for (const l of ls) {
    const t = l.trim();
    if (!t) { if (cur.length) out.push(cur.join(" ")), (cur = []); continue; }
    if (/^[•●]/.test(t) && cur.length) { out.push(cur.join(" ")); cur = []; }
    cur.push(t);
  }
  if (cur.length) out.push(cur.join(" "));
  // A heading line ("Example 1", "Potential Assessment Considerations") is a paragraph of its own; a sentence that a
  // page break cut in two is joined again.
  const split = out.flatMap((p) => { const m = p.match(/^(Example \d+|Potential Assessment Considerations)\s+(.+)$/); return m ? [m[1], m[2]] : [p]; });
  const joined = [];
  for (const p of split.map((x) => squash(x).replace(/^[•●]\s*/, "• "))) {
    const prev = joined.at(-1);
    if (prev && !/[.:?!”")\]]$/.test(prev) && /^[a-z(]/.test(p) && !/^(Example \d+|Potential Assessment Considerations)$/.test(prev)) joined[joined.length - 1] = `${prev} ${p}`;
    else joined.push(p);
  }
  return joined;
};

const starts = [];
lines.forEach((l, i) => { const m = l.match(/^([A-Z]{2}\.L3-[\d.]+E)\s+[–-]\s+[A-Z]/); if (m) starts.push({ i, id: m[1].replace(/E$/, "e") }); });
must(starts.length === 24, `24 requirement sections (found ${starts.length})`);
const reqs = {};
starts.forEach((s, k) => {
  const id = s.id, key = id.toUpperCase(), cat = l3.get(key);
  must(cat, `${id} is a Level 3 requirement`);
  must(!reqs[cat.id], `${id} appears once`);
  const sec = lines.slice(s.i + 1, k + 1 < starts.length ? starts[k + 1].i : lines.length);
  const at = (re) => sec.findIndex((l) => re.test(l.trim()));
  const iObj = at(/^ASSESSMENT OBJECTIVES/), iMeth = at(/^POTENTIAL ASSESSMENT METHODS/), iDisc = at(/^DISCUSSION/), iFur = at(/^FURTHER DISCUSSION/), iKey = at(/^KEY REFERENCES/);
  must(iObj > 0 && iMeth > iObj && iDisc > iMeth && iFur > iDisc && iKey > iFur, `${id}: the guide's sections in order`);
  const statement = squash(sec.slice(0, iObj).join(" "));
  must(norm(statement) === norm(cat.text), `${id}: the statement matches 32 CFR 170\n  guide: ${statement}\n  rule:  ${cat.text}`);

  // Objectives: "[a] …", "[ODP1] …", continuing on the lines below.
  const objectives = [];
  for (const l of sec.slice(iObj + 1, iMeth)) {
    const t = l.trim();
    if (!t || /^Determine if:?$/.test(t)) continue;
    const m = t.match(/^\[([A-Za-z0-9]+)\]\s*(.*)$/);
    if (m) objectives.push({ id: `${cat.id.replace(/^[A-Z]{2}\.L3-/, "")}[${m[1].toLowerCase()}]`, text: m[2] });
    else { must(objectives.length, `${id}: objective text before the first objective: ${t}`); objectives.at(-1).text += ` ${t}`; }
  }
  must(objectives.length > 0, `${id}: objectives`);
  for (const o of objectives) o.text = squash(o.text).replace(/;?\s*(and|or)?$/, "").replace(/[;.]$/, "");

  // Methods: Examine / Interview / Test, each "[SELECT FROM: …]".
  const meth = { examine: "", interview: "", test: "" };
  let cur = null;
  for (const l of sec.slice(iMeth + 1, iDisc)) {
    const t = l.trim();
    if (/^(Examine|Interview|Test)$/.test(t)) { cur = t.toLowerCase(); continue; }
    if (cur && t) meth[cur] += ` ${t}`;
  }
  for (const k2 of Object.keys(meth)) meth[k2] = squash(meth[k2]).replace(/^\[SELECT FROM:\s*/i, "").replace(/\]\.?$/, "");
  must(meth.examine && meth.interview && meth.test, `${id}: examine, interview and test`);

  reqs[cat.id] = {
    name: names.get(key) ?? "", objectives, ...meth,
    discussion: paras(sec.slice(iDisc + 1, iFur)).join("\n\n"),
    further: paras(sec.slice(iFur + 1, iKey)).join("\n\n"),
  };
  must(reqs[cat.id].name, `${id}: its name in the table of contents`);
});
must(Object.keys(reqs).length === 24, "all 24 requirements");

const sha256 = crypto.createHash("sha256").update(fs.readFileSync(pdf)).digest("hex");
const doc = {
  source: { title: "CMMC Assessment Guide – Level 3", publisher: "DoD CIO", id: "DoD-CIO-00004", version, url: "https://dodcio.defense.gov/CMMC/Documentation/", file: path.basename(pdf), sha256 },
  reqs: Object.fromEntries(bundle.cmmc.l3.map((r) => [r.id, reqs[r.id]])),
};
fs.writeFileSync(out, JSON.stringify(doc, null, 1) + "\n");
const n = Object.values(reqs).reduce((k, r) => k + r.objectives.length, 0);
console.log(`Wrote ${out}: 24 requirements, ${n} objectives (version ${version}, SHA-256 ${sha256}).`);
