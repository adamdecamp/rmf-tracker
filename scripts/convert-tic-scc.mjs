// Rebuilds the bundled CISA TIC 3.0 Security Capabilities Catalog profile in data/profiles from CISA's PDF:
//   node scripts/convert-tic-scc.mjs "TIC 3.0 Security Capabilities Catalog v3.3.pdf" data/profiles
// The source is CISA's "Trusted Internet Connections 3.0, TIC Core Guidance Volume 3: Security Capabilities Catalog",
// Version 3.3 (September 2026), TLP:CLEAR. cisa.gov refuses downloads from the cloud environment this was built in, so
// the user supplied the PDF.
// The profile has the capability tables of Section 4 (Tables 3 to 15): one heading per table (Universal Security
// Capabilities, Files PEP Security Capabilities …), keyed by its capabilities' shared ID prefix (3.UNI, 3.PEP.FI …),
// over its capabilities, IDs as printed (3.UNI.BRECO), titled by the Capability column. Each capability's text is its
// Description, then its NIST CSF Mapping cell on a line of its own under that heading.
// Five Universal capabilities are printed 3.UNL.* (one as "3 UNL.SCRMA"), not 3.UNI.*: by the user's decision they keep
// the printed 3.UNL (SCRMA with the dot the other four have) under the 3.UNI heading.
// Table 2 (the five security objectives, which have no IDs), the prose and Appendix A (glossary) are left out.
// Reads words with their positions (pdftotext -bbox, scripts/pdf-words.mjs): a capability starts at a line with an ID in
// the Capability Identifier column; lines up to the next one, also on the next page under the repeated column
// headings, belong to it.
// Checks: the first page names Version 3.3 of September 2026; every ID has its table's prefix and comes once; every
// NIST CSF Mapping cell is a list of CSF 2.0 category codes; every word under a table's headings lands in a column; the
// counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 129, requirements: 116 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-tic-scc.mjs <TIC 3.0 Security Capabilities Catalog 3.3 PDF> <output folder>"); process.exit(1); }
const problems = [];
const pages = pdfWords(pdf);
const text = (l) => l.words.map((w) => w.t).join(" ");
const first = pages[0].lines.map(text).join(" ");
if (!/TIC Core Guidance Volume 3: Security Capabilities Catalog Publication: September 2026 Version 3\.3/.test(first)) problems.push("This isn't the Security Capabilities Catalog 3.3 of September 2026.");

const ID = /^3\.?(UNI|UNL|PEP\.[A-Z]{2})\.([A-Z]+)$/;
// IDs printed with a space in them (the space is dropped): "3 UNL.SCRMA", "3.PE P.EM.EDRPR".
const SPACED = ["3 UNL.SCRMA", "3.PE P.EM.EDRPR"];
const spaced = [];
const CSF = /^(?:(?:GV|ID|PR|DE|RS|RC)\.[A-Z]{2}[.,]? ?)+$/;
const rows = [];
let table = null, cur = null, cols = null;
for (const pg of pages) {
  let on = false;
  for (let i = 0; i < pg.lines.length; i++) {
    const l = pg.lines[i], t = text(l);
    const cap = /^Table (\d+): (.*)$/.exec(t);
    if (cap) { table = { n: +cap[1], title: cap[2] }; cur = null; on = false; continue; }
    if (/^CISA \| DEFEND TODAY/.test(t)) { on = false; continue; }
    // The column headings: "Capability … Description … NIST CSF", over "Identifier … Mapping" or on one line.
    const d = l.words.find((w) => w.t === "Description");
    if (d && table && table.n >= 3) {
      const near = pg.lines.slice(Math.max(0, i - 2), i + 3).flatMap((x) => x.words);
      const nist = near.find((w) => w.t === "NIST"), idw = near.filter((w) => w.t === "Capability").sort((a, b) => a.x - b.x)[1];
      if (!nist || !idw) { problems.push(`Page ${pg.page}: column headings not found.`); continue; }
      cols = { id: idw.x - 4, desc: d.x - 4, csf: nist.x - 4 };
      on = true;
      // Skip the rest of the heading lines.
      while (pg.lines[i + 1] && /^(?:Identifier|Mapping|Identifier Mapping|Capability Identifier|NIST CSF)$/.test(text(pg.lines[i + 1]))) i++;
      continue;
    }
    if (!on) continue;
    if (/^\d+(?:\.\d+)*\.? [A-Z]{2,}/.test(t)) { on = false; table = null; cur = null; continue; } // "4.2 POLICY …", "5. CONCLUSION"
    // Footnote marks (raised numbers) are left out, as the footnotes are.
    const cell = (a, b) => l.words.filter((w) => !w.sup && w.x >= a && w.x < b);
    // A footnote at the foot of the page runs to the page footer.
    if (/^\d{1,2}$/.test(l.words[0].t) && l.words[0].x < cols.id && !cell(cols.id, cols.desc).some((w) => /^3/.test(w.t))) { on = false; continue; }
    for (const w of l.words) for (const e of [cols.id, cols.desc, cols.csf]) if (w.x < e && w.x2 > e + 4) problems.push(`Page ${pg.page}: "${w.t}" crosses a column edge.`);
    const idWords = cell(cols.id, cols.desc).map((w) => w.t).join(" ");
    const m = ID.exec(idWords.replace(/ /g, ""));
    if (m && / /.test(idWords)) spaced.push(idWords);
    if (m) {
      cur = { id: `3.${m[1]}.${m[2]}`, group: m[1] === "UNL" ? "UNI" : m[1], table, name: [], desc: [], csf: [], type: "Requirement" };
      rows.push(cur);
    } else if (idWords) { problems.push(`Page ${pg.page}: "${idWords}" in the Capability Identifier column.`); continue; }
    if (!cur) { problems.push(`Page ${pg.page}: text before the first capability: ${t}`); continue; }
    cur.name.push(cell(0, cols.id).map((w) => w.t).join(" "));
    cur.desc.push(cell(cols.desc, cols.csf).map((w) => w.t).join(" "));
    cur.csf.push(cell(cols.csf, Infinity).map((w) => w.t).join(" "));
  }
}
if (spaced.join() !== SPACED.join()) problems.push(`IDs printed with spaces: ${spaced.join(", ")}.`);
const join = (ls) => ls.filter(Boolean).join(" ").replace(/(?<=\w-) (?=[a-z])/g, "").replace(/\s+/g, " ").trim();
const outRows = [], seen = new Set(), heads = new Map();
for (const r of rows) {
  const prefix = `3.${r.group}`;
  if (!heads.has(r.table)) {
    if ([...heads.values()].some((h) => h.id === prefix)) problems.push(`Table ${r.table.n}: prefix ${prefix} again.`);
    const h = { id: prefix, parent: "", title: r.table.title, text: "", type: "Domain" };
    heads.set(r.table, h); outRows.push(h);
  } else if (heads.get(r.table).id !== prefix) problems.push(`${r.id} isn't under ${heads.get(r.table).id}.`);
  if (seen.has(r.id)) problems.push(`${r.id} comes twice.`);
  seen.add(r.id);
  const csf = join(r.csf), desc = join(r.desc);
  if (!CSF.test(csf)) problems.push(`${r.id}: NIST CSF Mapping "${csf}".`);
  if (!desc) problems.push(`${r.id}: no description.`);
  outRows.push({ id: r.id, parent: prefix, title: join(r.name), text: `${desc}\nNIST CSF Mapping: ${csf}`, type: "Requirement" });
}
const n = outRows.filter((r) => r.type === "Requirement").length;
if (outRows.length !== COUNTS.rows || n !== COUNTS.requirements) problems.push(`Counts: ${outRows.length} rows, ${n} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "cisa-tic-3-scc-3-3.csv"), csv(outRows));
console.log(`cisa-tic-3-scc-3-3.csv: ${outRows.length} rows, ${n} requirements.`);
