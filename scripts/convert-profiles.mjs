// Rebuilds the bundled framework profiles in data/profiles from the publishers' official files:
//   node scripts/convert-profiles.mjs <folder with the downloads> data/profiles
// The folder holds:
//   csf2-cprt.json     NIST CPRT export of CSF_2_0_0:
//                      https://csrc.nist.gov/extensions/nudp/services/json/nudp/framework/version/csf_2_0_0/export/json?element=all
//   asvs-5.0.0-en.csv  OWASP ASVS release v5.0.0_release asset OWASP_Application_Security_Verification_Standard_5.0.0_en.csv
// Output is RAMP's profile import sheet (ID, Parent, Title, Text, Type). After rebuilding, update the SHA-256 values in
// data/profiles/manifest.json; a test checks them.
import fs from "node:fs";
const [, , dir, out] = process.argv;
if (!dir || !out) { console.error("Usage: node scripts/convert-profiles.mjs <downloads folder> <output folder>"); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const write = (name, rows) => fs.writeFileSync(`${out}/${name}`, ["ID,Parent,Title,Text,Type", ...rows.map((r) => r.map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n");

// NIST CSF 2.0 Core: Functions and Categories as headings, Subcategories as requirements. Elements NIST marks as
// withdrawn (CSF 1.1 items, each with a withdraw_reason) and the implementation examples are left out.
const e = JSON.parse(fs.readFileSync(`${dir}/csf2-cprt.json`, "utf8")).response.elements;
const withdrawn = new Set(e.elements.filter((x) => x.element_type === "withdraw_reason").map((x) => x.element_identifier.replace(/^WR-/, "")));
const FN = ["GV", "ID", "PR", "DE", "RS", "RC"];
const pick = (t) => e.elements.filter((x) => x.element_type === t && !withdrawn.has(x.element_identifier));
const fns = pick("function"), cats = pick("category"), subs = pick("subcategory");
const rows = [];
for (const f of fns.sort((a, b) => FN.indexOf(a.element_identifier) - FN.indexOf(b.element_identifier))) {
  rows.push([f.element_identifier, "", f.title, f.text, "Domain"]);
  for (const c of cats.filter((c) => c.element_identifier.startsWith(`${f.element_identifier}.`)).sort((a, b) => a.element_identifier.localeCompare(b.element_identifier))) {
    rows.push([c.element_identifier, f.element_identifier, c.title, c.text, "Domain"]);
    for (const s of subs.filter((s) => s.element_identifier.startsWith(`${c.element_identifier}-`)).sort((a, b) => a.element_identifier.localeCompare(b.element_identifier)))
      rows.push([s.element_identifier, c.element_identifier, "", s.text, "Requirement"]);
  }
}
write("nist-csf-2.0.csv", rows);
console.log(`CSF 2.0: ${fns.length} functions, ${cats.length} categories, ${subs.length} subcategories (${withdrawn.size} withdrawn elements left out)`);

// OWASP ASVS 5.0.0: chapters and sections as headings, requirements titled with their level.
const text = fs.readFileSync(`${dir}/asvs-5.0.0-en.csv`, "utf8").replace(/^﻿/, "");
const recs = []; let row = [], cell = "", inq = false;
for (let i = 0; i < text.length; i++) {
  const ch = text[i];
  if (inq) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inq = false; } else cell += ch; continue; }
  if (ch === '"') inq = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); recs.push(row); row = []; cell = ""; } else cell += ch;
}
if (cell || row.length) { row.push(cell); recs.push(row); }
const head = recs[0], ix = (n) => head.indexOf(n);
const reqs = recs.slice(1).filter((r) => r.length >= head.length && r[ix("req_id")]);
const out2 = [], seenCh = new Set(), seenSec = new Set();
for (const r of reqs) {
  const ch = r[ix("chapter_id")], sec = r[ix("section_id")];
  if (!seenCh.has(ch)) { seenCh.add(ch); out2.push([ch, "", r[ix("chapter_name")], "", "Domain"]); }
  if (!seenSec.has(sec)) { seenSec.add(sec); out2.push([sec, ch, r[ix("section_name")], "", "Domain"]); }
  out2.push([r[ix("req_id")], sec, `Level ${r[ix("L")]}`, r[ix("req_description")], "Requirement"]);
}
write("owasp-asvs-5.0.0.csv", out2);
console.log(`ASVS 5.0.0: ${seenCh.size} chapters, ${seenSec.size} sections, ${reqs.length} requirements`);
