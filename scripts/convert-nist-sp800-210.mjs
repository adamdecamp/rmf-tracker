// Rebuilds the bundled NIST SP 800-210 profile in data/profiles from NIST's official PDF of the publication:
//   node scripts/convert-nist-sp800-210.mjs <NIST.SP.800-210.pdf> data/profiles
// The PDF is "NIST Special Publication 800-210, General Access Control Guidance for Cloud Systems" (July 2020):
//   https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-210.pdf (DOI 10.6028/NIST.SP.800-210)
// scripts/pdf-tagged.mjs reads its paragraphs and headings. One page (18) has all its text under one tag in NIST's
// PDF, so headings are also found inside a block's lines, and there a paragraph ends at a short line ending in a
// full stop.
//
// SP 800-210 is guidance. The profile holds its access control guidance, the sections NIST maps to SP 800-53 in its
// appendix table: chapters 3 (IaaS), 4 (PaaS) and 5 (SaaS) as headings; each guidance
// and recommendations section as a requirement with NIST's number and title (3.1 Guidance for Network … 5.9
// Recommendations for SaaS Access Control); chapter 6, which has no sections, as one requirement. Text is NIST's, a paragraph per line. The tables of potential policy rules (subject,
// operation, object, environment conditions), captions and footnotes are left out.
//
// References: the appendix table, "Mapping the cloud access control guidance to the AC controls listed in NIST SP
// 800-53, Revision 4", one row per control, written as data/profiles/nist-sp800-210-references.csv.
// After rebuilding, update the SHA-256 values in data/profiles/manifest.json; a test checks them.
import fs from "node:fs";
import { pdfBlocks, joinLines } from "./pdf-tagged.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-nist-sp800-210.mjs <NIST.SP.800-210.pdf> <output folder>"); process.exit(1); }
const B = pdfBlocks(pdf);
if (!B.some((b) => /General Access Control Guidance for Cloud Systems/i.test(joinLines(b.lines)))) { console.error("This doesn't look like NIST SP 800-210."); process.exit(1); }
const problems = [];

const CHAPTERS = { 3: "Access Control Guidance for IaaS", 4: "Access Control Guidance for PaaS", 5: "Access Control Guidance for SaaS", 6: "Access Control Guidance for Inter- and Intra- Operation" };
const SECTIONS = {
  "3.1": "Guidance for Network", "3.2": "Guidance for Hypervisor", "3.3": "Guidance for Virtual Machines", "3.4": "Guidance for APIs", "3.5": "Recommendations for IaaS Access Control",
  "4.1": "Guidance for Memory Data", "4.2": "Guidance for APIs", "4.3": "Recommendations for PaaS Access Control",
  "5.1": "Guidance for Data Owner’s Control", "5.2": "Guidance for Confidentiality", "5.3": "Guidance for Privilege Management", "5.4": "Guidance for Multiple Replicas of Data",
  "5.5": "Guidance for Multi-tenancy", "5.6": "Guidance for Attribute and Role Management", "5.7": "Guidance for Policies", "5.8": "Guidance for APIs", "5.9": "Recommendations for SaaS Access Control",
};
const HEAD = new Map([...Object.entries(CHAPTERS).map(([n, t]) => [`${n} ${t}`, n]), ...Object.entries(SECTIONS).map(([n, t]) => [`${n} ${t}`, n]), ["7 Conclusions", "7"]]);

// Body text as a run of units: a heading (by its number) or a paragraph. Blocks below the body size (tables of policy
// rules, captions, footnotes) and lone footnote marks are left out; a block that continues the one before (a
// citation, a span, text starting in lower case or with punctuation) is joined to it.
const BODY = 11, units = [];
let started = false;
const para = (lines) => {
  const text = joinLines(lines);
  const last = units.at(-1);
  if (last?.para !== undefined && /^[a-z;,.:)\]]/.test(text)) last.para += /^[;,.:)\]]/.test(text) ? text : ` ${text}`;
  else units.push({ para: text });
};
for (const b of B) {
  if (!started) { if (/^H/.test(b.tag) && joinLines(b.lines) === "3 Access Control Guidance for IaaS") started = true; else continue; }
  if (b.size < BODY || b.lines.every((l) => /^\d+$/.test(l))) continue;
  if (["Span", "Reference", "Link"].includes(b.tag) && units.at(-1)?.para !== undefined) { const t = joinLines(b.lines); units.at(-1).para += /^[;,.:)\]]/.test(t) ? t : ` ${t}`; continue; }
  // Headings may sit inside a block's lines (page 18); paragraphs there end at a short line ending in a full stop.
  const width = Math.max(...b.lines.map((l) => l.length));
  let run = [];
  for (const l of b.lines) {
    if (HEAD.has(l)) { if (run.length) para(run); run = []; units.push({ head: HEAD.get(l) }); continue; }
    run.push(l);
    if (b.lines.length > 15 && /\.$/.test(l) && l.length < width * 0.75) { para(run); run = []; }
  }
  if (run.length) para(run);
  if (units.some((u) => u.head === "7")) break;
}

const rows = [];
let cur = null;
const flush = () => { if (cur) { rows.push([cur.id, cur.parent, cur.title, cur.paras.join("\n"), cur.type]); if (cur.type === "Requirement" && !cur.paras.length) problems.push(`${cur.id}: no text`); } cur = null; };
for (const u of units) {
  if (u.head === "7") break;
  if (u.head) {
    flush();
    if (CHAPTERS[u.head]) {
      // Chapter 6 has no sections: it is one requirement of its own.
      cur = { id: u.head, parent: "", title: CHAPTERS[u.head], paras: [], type: u.head === "6" ? "Requirement" : "Domain" };
    } else cur = { id: u.head, parent: u.head.split(".")[0], title: SECTIONS[u.head], paras: [], type: "Requirement" };
    continue;
  }
  if (cur) cur.paras.push(u.para); else problems.push(`Text before the first heading: ${u.para.slice(0, 60)}`);
}
flush();
for (const id of [...Object.keys(CHAPTERS), ...Object.keys(SECTIONS)]) if (!rows.some((r) => r[0] === id)) problems.push(`Heading not found: ${id}`);

// ---- The appendix table: "3.1 Guidance for Network" then its AC controls, which may wrap ("AC-" / "21, AC-22") ----
const ai = B.findIndex((b) => /^H/.test(b.tag) && /Access Control \(AC\) Family Mapping$/.test(joinLines(b.lines)));
if (ai < 0) problems.push("Couldn't find the appendix table.");
const cells = B.slice(ai + 1).map((b) => joinLines(b.lines)).filter((t) => t && !/^AC-\d+:/.test(t));
const refs = [];
let rowId = null, acc = "";
const take = () => { if (rowId) for (const c of acc.replace(/AC-\s+/g, "AC-").split(/,\s*/).map((x) => x.trim()).filter(Boolean)) { if (!/^AC-\d+$/.test(c)) problems.push(`${rowId}: can't read control "${c}"`); else refs.push([rowId, "SP 800-53 Rev 4", c]); } };
for (const c of cells) {
  const m = /^(\d\.\d) Guidance for /.exec(c);
  if (m) { take(); rowId = m[1]; acc = ""; continue; }
  if (rowId && /^AC-[\dAC,\s-]*$/.test(c)) acc += (acc ? ", " : "") + c;
}
take();
const mapped = new Set(refs.map((r) => r[0]));
for (const id of Object.keys(SECTIONS)) if (/^Guidance/.test(SECTIONS[id]) && !mapped.has(id)) problems.push(`${id}: not in the mapping table`);

const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (head, rs) => [head, ...rs.map((r) => r.map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n";
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/nist-sp800-210.csv`, csv("ID,Parent,Title,Text,Type", rows));
fs.writeFileSync(`${out}/nist-sp800-210-references.csv`, csv("SP 800-210 section,Source,Reference", refs));
console.log(`${out}/nist-sp800-210.csv: ${rows.filter((r) => r[4] === "Domain").length} chapters with sections, ${rows.filter((r) => r[4] === "Requirement").length} guidance sections; ${refs.length} SP 800-53 Rev. 4 references`);
if (problems.length) { console.log("Check:"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
