// Rebuilds the bundled CSfC Campus WLAN Capability Package profile in data/profiles from a text extract of NSA's PDF:
//   node scripts/convert-csfc-wlan-cp.mjs "Campus WLAN CP 3.2.0 text extract.txt" data/profiles
// The source is NSA's Commercial Solutions for Classified (CSfC) Campus Wireless Local Area Network (WLAN) Capability
// Package 3.2.0 (27 March 2026), published on nsa.gov. nsa.gov refuses downloads from the cloud environment this was
// built in, so the user supplied a plain-text extract of that PDF, one line per text line, which this reads; it works
// as scripts/convert-csfc-ma-cp.mjs does for the Mobile Access CP's extract.
// The profile has the requirement tables of Sections 11 to 15 (Tables 7, 8, 10 to 14 and 19 to 35): one heading per
// requirement digraph, titled as its table, over its requirements, IDs as printed (WLAN-PS-1). Each requirement's
// text is its Requirement Description, then its Threshold/Objective and Alternative columns, each on a line of its
// own under the table's column heading. The algorithm tables (9, 15 to 18) and the prose between tables are left
// out, as is Appendix (Table 36, the Tactical Implementation Overlay, which restates requirements with other values).
// A requirement starts at a line beginning with the next number of the table's digraph (WLAN-PS-7 after WLAN-PS-6);
// other IDs at the start of a line belong to the Alternative column. GD runs over two tables (Table 6 lists both):
// Table 32, Use and Handling of Solutions (WLAN-GD-1 to 31), and Table 34, Role-Based Personnel (WLAN-GD-32 on);
// its heading takes Table 32's title.
// Checks: every table's IDs run without a gap, every letter and digit of the requirement rows lands in the profile,
// and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 355, requirements: 332 };
const [, , txt, out] = process.argv;
if (!txt || !out) { console.error("Usage: node scripts/convert-csfc-wlan-cp.mjs <Campus WLAN CP 3.2.0 text extract> <output folder>"); process.exit(1); }
// The extract has U+0002 where the PDF has a hyphen it can break a line at ("re\u0002authentication", "WLAN\u0002PS-22").
const raw = fs.readFileSync(txt, "utf8").replace(/\r/g, "").replace(/\u0002/g, "-");
const problems = [];
if (!/^COMMERCIAL SOLUTIONS for CLASSIFIED \n\(CSfC\)\nCampus Wireless Local Area Network \(WLAN\) \nCapability Package 3\.2\.0\nVersion 3\.2\.0\n27 March 2026/.test(raw)) problems.push("This isn't the Campus WLAN CP 3.2.0 of 27 March 2026.");
const L = raw.split("\n");
const from = L.findIndex((l) => /^11 REQUIREMENTS FOR SELECTING COMPONENTS/.test(l));
const to = L.findIndex((l, i) => i > from && /^Table 36\. Tactical Implementation Overlay Requirements/.test(l));
if (from < 0 || to < from) { console.error("Sections 11 to 15 weren't found."); process.exit(1); }
// The Threshold/Objective cell starts a line or ends the description's last line ("… disabled. O Optional"), then the
// Alternative cell, if any, runs to the next requirement.
// ("… inactivity.T=O", "… disabled. O Optional", "… connections. O WLAN-PR-4", "T=O MDF EUD: WLAN-PS-4; or").
const COLS = /^(.*?)(?:^|\s+|(?<=\.))()(T ?= ?O|T|O)(?:\s+(Optional|WLAN-[A-Z]+-\d+\b.*|[A-Z][A-Za-z]*(?:\/ ?[A-Z][a-z]+)? EUD:.*))?\s*$/;
// Footnote numbers set after a word; the footnote itself, at the foot of the page, is left out.
const FOOTNOTE_MARKS = [];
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
  // The column headings, repeated on each page a table runs onto.
  if (/^Req # Requirement Description/.test(t)) { on = true; if (cur) cur.paged = true; continue; }
  // A note after Table 32, pointing to the rest of GD in Table 34.
  if (/^Additional WLAN-GD requirements can be found in Section 14\.$/.test(t)) continue;
  // The rest of the column headings, a line each.
  if (/^(?:O?bjective Alternative|Threshold ?\/?|Objective|Alternative)$/.test(t)) continue;
  if (!on) continue;
  // A footnote at the foot of the page ("1 In some cases, …") runs to the page number.
  if (cur && /^\d [A-Z][a-z]/.test(t)) { foot = true; continue; }
  const id = /^WLAN-([A-Z0-9]+)-(\d+)\b\s*(.*)$/.exec(t);
  if (id) {
    const [, dg, n, rest] = id, num = Number(n);
    const prev = last.get(dg);
    // An ID alone on a line, or followed by "; or" or "and", is part of an Alternative cell ("WLAN-MFA-1 or" over "WLAN-MFA-3").
    if (rest && !/^(?:;|and\b|or\b)/.test(rest) && ((prev === undefined && !domains.has(dg) && (num === 0 || num === 1)) || (prev !== undefined && num === prev + 1 && (cur?.dg === dg || (!cur && dg === "GD"))))) {
      if (!domains.has(dg)) { domains.set(dg, table); rows.push({ id: dg, parent: "", title: table, text: "", type: "Domain" }); }
      last.set(dg, num);
      cur = { id: `WLAN-${dg}-${num}`, parent: dg, title: "", desc: [], cols: null, alt: [], type: "Requirement", dg };
      rows.push(cur); want += `WLAN${dg}${num}`;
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
  // A description can run onto the next page after its row's Threshold/Objective cell (WLAN-PS-11: "… physically
  // separate" | T=O | then "components, such that …" over the page break); an Alternative cell never starts lowercase.
  if (cur.cols && cur.paged && !cur.alt.length && /^[a-z]/.test(t) && want.endsWith(cur.toLine + t)) {
    cur.desc.push(t);
    want = want.slice(0, -(cur.toLine + t).length) + t + cur.toLine; // the letter check reads it in profile order
    return;
  }
  if (cur.cols) { cur.alt.push(t); return; }
  const m = COLS.exec(t);
  if (m && (m[1] === "" || /\.$/.test(m[1]))) {
    if (m[1]) cur.desc.push(m[1]);
    cur.cols = { cap: "", to: m[3].replace(/ /g, "") };
    cur.toLine = t;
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
  r.mark = `WLAN${r.dg}${r.id.split("-").at(-1)}`;
  delete r.desc; delete r.cols; delete r.alt;
}
const got = an(rows.filter((r) => r.type === "Requirement").map((r) => r.mark + r.text.replace(/^(Capabilities|Threshold\/Objective|Alternative): /gm, "")).join(""));
if (got !== an(want)) { const a = got, b = an(want); let i = 0; while (a[i] === b[i]) i++; problems.push(`Text check failed at ${i}: "${a.slice(i, i + 50)}" vs "${b.slice(i, i + 50)}".`); }
for (const r of rows) { delete r.mark; delete r.dg; }
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.slice(0, 30).join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "nsa-csfc-wlan-cp-3-2.csv"), csv(rows));
console.log(`nsa-csfc-wlan-cp-3-2.csv: ${rows.length} rows, ${reqs} requirements.`);
