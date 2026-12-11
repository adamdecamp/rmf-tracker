// Rebuilds the bundled C2M2 profile in data/profiles from DOE's official PDF of the model:
//   node scripts/convert-doe-c2m2.mjs <C2M2 Version 2.1 June 2022.pdf> data/profiles
// The PDF is "Cybersecurity Capability Maturity Model (C2M2), Version 2.1" (June 2022), published by the U.S.
// Department of Energy: https://www.energy.gov/sites/default/files/2022-06/C2M2%20Version%202.1%20June%202022.pdf
// scripts/pdf-tagged.mjs reads its headings, paragraphs and list items.
//
// The profile is Section 6, the model itself: each of the 10 domains is a heading with C2M2's short name as its ID
// (ASSET … PROGRAM) and its purpose as text; each objective is a heading under it (ASSET-1 Manage IT and OT Asset
// Inventory); and each practice is a requirement with C2M2's ID (ASSET-1a), titled with its maturity indicator level
// (MIL1, MIL2 or MIL3) and with the practice as its text. Checks the model's own counts: 10 domains and 356 practices
// (Section 4), each objective's practices lettered a, b, c … without a gap, and each objective's MIL1 to MIL3 in
// order. The domains' introductions and examples, and the rest of the document, are left out.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import { pdfBlocks, joinLines } from "./pdf-tagged.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-doe-c2m2.mjs <C2M2 Version 2.1 June 2022.pdf> <output folder>"); process.exit(1); }
const B = pdfBlocks(pdf);
const text = (b) => joinLines(b.lines);
if (!B.some((b) => /^6\. MODEL DOMAINS$/.test(text(b))) || !B.some((b) => /Version 2\.1/.test(text(b)))) { console.error("This doesn't look like C2M2 Version 2.1."); process.exit(1); }
const problems = [];

const start = B.findIndex((b) => b.tag === "H1" && /^6\. MODEL DOMAINS$/.test(text(b)));
const end = B.findIndex((b, i) => i > start && b.tag === "H1" && /^APPENDIX A/.test(text(b)));
if (start < 0 || end < 0) problems.push("Couldn't find Section 6.");
const domains = [];
let dom = null, obj = null, mil = null, inPractices = false;
for (const b of B.slice(start + 1, end)) {
  const t = text(b);
  const h = b.tag === "H2" ? /^6\.\d+ (.+) \(([A-Z-]+)\)$/.exec(t) : null;
  if (h) { dom = { id: h[2], name: h[1], purpose: "", objectives: [] }; domains.push(dom); obj = null; inPractices = false; continue; }
  if (!dom) continue;
  if (/^Purpose: /.test(t) && !dom.purpose) { dom.purpose = t.replace(/^Purpose: /, ""); continue; }
  if (t === "Objectives and Practices") { inPractices = true; continue; }
  if (!inPractices || b.size < 10) continue;
  const o = b.tag === "P" ? /^(\d+)\.? ([A-Z].+)$/.exec(t) : null; // "3 Management Activities…" has no full stop in THREAT
  if (o) { obj = { n: Number(o[1]), name: o[2], practices: [] }; dom.objectives.push(obj); mil = null; continue; }
  const m = /^MIL ?([123])$/.exec(t);
  if (m) { mil = Number(m[1]); continue; }
  if (/^No practice at MIL[123]$/.test(t)) continue;
  const p = /^([a-z])\. (.+)$/.exec(t);
  if (p && obj && mil) { obj.practices.push({ letter: p[1], mil, text: p[2] }); continue; }
  if (obj?.practices.length && b.tag === "LBody") { const q = obj.practices.at(-1); q.text = /\S-$/.test(q.text) ? q.text + t : `${q.text} ${t}`; continue; }
  problems.push(`${dom.id}: unexpected text: ${t.slice(0, 70)}`);
}

// ---- Checks ----
const practices = domains.flatMap((d) => d.objectives.flatMap((o) => o.practices));
if (domains.length !== 10) problems.push(`${domains.length} domains, not 10`);
if (practices.length !== 356) problems.push(`${practices.length} practices, not 356`);
for (const d of domains) {
  if (!d.purpose) problems.push(`${d.id}: no purpose`);
  d.objectives.forEach((o, i) => {
    if (o.n !== i + 1) problems.push(`${d.id}-${o.n}: objectives out of order`);
    o.practices.forEach((p, j) => { if (p.letter !== String.fromCharCode(97 + j)) problems.push(`${d.id}-${o.n}${p.letter}: letters out of order`); });
    if (o.practices.some((p, j) => j && p.mil < o.practices[j - 1].mil)) problems.push(`${d.id}-${o.n}: MILs out of order`);
    if (!o.practices.length) problems.push(`${d.id}-${o.n}: no practices`);
  });
  const last = d.objectives.at(-1);
  if (!last || !new RegExp(`^Management Activities for the ${d.id} domain$`).test(last.name)) problems.push(`${d.id}: last objective isn't its Management Activities`);
}

// ---- Write ----
const rows = [];
for (const d of domains) {
  rows.push([d.id, "", d.name, d.purpose, "Domain"]);
  for (const o of d.objectives) {
    rows.push([`${d.id}-${o.n}`, d.id, o.name, "", "Domain"]);
    for (const p of o.practices) rows.push([`${d.id}-${o.n}${p.letter}`, `${d.id}-${o.n}`, `MIL${p.mil}`, p.text, "Requirement"]);
  }
}
const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const file = `${out}/doe-c2m2-2.1.csv`;
fs.writeFileSync(file, ["ID,Parent,Title,Text,Type", ...rows.map((r) => r.map((c) => q(String(c))).join(","))].join("\r\n") + "\r\n");
const byMil = [1, 2, 3].map((n) => practices.filter((p) => p.mil === n).length);
console.log(`${file}: ${domains.length} domains, ${domains.reduce((n, d) => n + d.objectives.length, 0)} objectives, ${practices.length} practices (MIL1 ${byMil[0]}, MIL2 ${byMil[1]}, MIL3 ${byMil[2]})`);
if (problems.length) { console.log(`Check (${problems.length}):`); for (const p of problems.slice(0, 40)) console.log("  " + p); process.exitCode = 1; }
