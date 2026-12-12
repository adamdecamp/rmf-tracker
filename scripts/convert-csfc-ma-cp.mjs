// Rebuilds the bundled CSfC Mobile Access Capability Package profile in data/profiles from a text extract of NSA's PDF:
//   node scripts/convert-csfc-ma-cp.mjs "U_Mobile_Access_Capability_Package_v2_8_0.pdf.txt" data/profiles
// The source is NSA's Commercial Solutions for Classified (CSfC) Mobile Access Capability Package 2.8.0 (27 March 2026),
// published on nsa.gov (Commercial Solutions for Classified Program, Capability Packages) as
// U_Mobile_Access_Capability_Package_v2_8_0.pdf. nsa.gov refuses downloads from the cloud environment this was built
// in, so the user supplied a plain-text extract of that PDF, one line per text line, which this reads.
// The profile has the requirement tables of Sections 11 to 15 (Tables 11 and 12, 21 to 42): one heading per
// requirement digraph (PS, SR, CR …, as in Table 10), titled as its table, over its requirements, IDs as printed
// (MA-PS-1). Each requirement's text is its Requirement Description, then its Capabilities, Threshold/Objective and
// Alternative columns, each on a line of its own under the table's column heading. The algorithm tables (13 to 20)
// and the prose between tables are left out, as is Appendix E (Table 43, the Tactical Implementation Overlay, which
// restates requirements with other values).
// A requirement starts at a line beginning with the next number of the table's digraph (MA-PS-7 after MA-PS-6); other
// IDs at the start of a line belong to the Alternative column.
// Checks: every table's IDs run without a gap, every letter and digit of the requirement rows lands in the profile,
// and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 439, requirements: 415 };
const [, , txt, out] = process.argv;
if (!txt || !out) { console.error("Usage: node scripts/convert-csfc-ma-cp.mjs <MA CP 2.8.0 text extract> <output folder>"); process.exit(1); }
const raw = fs.readFileSync(txt, "utf8").replace(/\r/g, "");
const problems = [];
if (!/^COMMERCIAL SOLUTIONS for CLASSIFIED \n\(CSfC\)\nMobile Access\nCapability Package 2\.8\.0\nVersion 2\.8\.0\n27 March 2026/.test(raw)) problems.push("This isn't the MA CP 2.8.0 of 27 March 2026.");
const L = raw.split("\n");
const from = L.findIndex((l) => /^11 REQUIREMENTS FOR SELECTING COMPONENTS/.test(l));
const to = L.findIndex((l, i) => i > from && /^Table 43\. Tactical Implementation Overlay Requirements/.test(l));
if (from < 0 || to < from) { console.error("Sections 11 to 15 weren't found."); process.exit(1); }
const CAP = String.raw`(?:[A-Z]{1,2}|All|ALL)(?:,\s*(?:[A-Z]{1,2}|All|ALL))*`;
// The Capabilities and Threshold/Objective cells end the description's last line ("… later. T T MA-TE-11"; once with
// no space: "split-tunneling.All T=O"), then the Alternative cell, if any, runs to the next requirement.
const COLS = new RegExp(String.raw`^(.*?)(?:^|\s+|(?<=\.))(?:(${CAP})\s+)?(T ?= ?O|T|O)(?:\s+(.*?))?\s*$`);
// Footnote numbers set after a word; the footnote itself, at the foot of the page, is left out.
const FOOTNOTE_MARKS = [/(?<=in transit\.)1(?=$|\s)/];
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const rows = [], domains = new Map();
let on = false, table = "", cur = null, foot = false, want = "";
const last = new Map();
for (let k = from; k < to; k++) {
  const l = L[k].replace(/\s+$/, "");
  const t = l.trim();
  if (l === " " || l === "") { if (foot && /^\d+$/.test(L[k + 1]?.trim() ?? "")) foot = false; continue; }
  if (/^\d{1,3}$/.test(t)) { foot = false; continue; }
  if (foot) continue;
  const tm = /^Table (\d+)\. (.*)$/.exec(t);
  if (tm) { table = tm[2].trim(); on = false; cur = null; continue; }
  if (/^\d+(\.\d+)* [A-Z][A-Z]/.test(t) && !/^\d+ [A-Z][a-z]/.test(t)) { on = false; cur = null; continue; }
  if (/^Req # Requirement Description/.test(t)) { on = true; continue; }
  if (/^O?bjective Alternative$/.test(t)) continue;
  if (!on) continue;
  // A footnote at the foot of the page ("1 In some cases, …") runs to the page number.
  if (cur && /^\d [A-Z][a-z]/.test(t)) { foot = true; continue; }
  const id = /^MA-([A-Z0-9]+)-(\d+)\b\s*(.*)$/.exec(t);
  if (id) {
    const [, dg, n, rest] = id, num = Number(n);
    const prev = last.get(dg);
    if ((prev === undefined && !domains.has(dg) && (num === 0 || num === 1)) || (prev !== undefined && num === prev + 1 && cur?.dg === dg)) {
      if (!domains.has(dg)) { domains.set(dg, table); rows.push({ id: dg, parent: "", title: table, text: "", type: "Domain" }); }
      last.set(dg, num);
      cur = { id: `MA-${dg}-${num}`, parent: dg, title: "", desc: [], cols: null, alt: [], type: "Requirement", dg };
      rows.push(cur); want += `MA${dg}${num}`;
      if (rest) feed(rest);
      continue;
    }
  }
  if (!cur) { problems.push(`Text before a requirement in ${table}: ${t.slice(0, 60)}`); continue; }
  feed(t);
}
function feed(t) {
  for (const re of FOOTNOTE_MARKS) t = t.replace(re, "");
  want += t;
  if (cur.cols) { cur.alt.push(t); return; }
  const m = COLS.exec(t);
  if (m && (m[2] || m[1] === "")) {
    if (m[1]) cur.desc.push(m[1]);
    cur.cols = { cap: m[2] ?? "", to: m[3].replace(/ /g, "") }; // ("T =O" once, in MA-EU-34)
    if (m[4]) cur.alt.push(m[4]);
  } else cur.desc.push(t);
}
for (const r of rows.filter((x) => x.type === "Requirement")) {
  const desc = r.desc.join(" ").replace(/(\S)- (?=[a-z])/g, "$1-").replace(/\s+/g, " ").trim();
  const lines = [desc];
  if (r.cols) {
    if (r.cols.cap) lines.push(`Capabilities: ${r.cols.cap}`);
    lines.push(`Threshold/Objective: ${r.cols.to}`);
    if (r.alt.length) lines.push(`Alternative: ${r.alt.join(" ").replace(/\s+/g, " ").trim()}`);
  }
  r.text = lines.join("\n");
  r.mark = `MA${r.dg}${r.id.split("-").at(-1)}`;
  delete r.desc; delete r.cols; delete r.alt;
}
const got = an(rows.filter((r) => r.type === "Requirement").map((r) => r.mark + r.text.replace(/^(Capabilities|Threshold\/Objective|Alternative): /gm, "")).join(""));
if (got !== an(want)) { const a = got, b = an(want); let i = 0; while (a[i] === b[i]) i++; problems.push(`Text check failed at ${i}: "${a.slice(i, i + 50)}" vs "${b.slice(i, i + 50)}".`); }
for (const r of rows) { delete r.mark; delete r.dg; }
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.slice(0, 30).join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "nsa-csfc-ma-cp-2-8.csv"), csv(rows));
console.log(`nsa-csfc-ma-cp-2-8.csv: ${rows.length} rows, ${reqs} requirements.`);
