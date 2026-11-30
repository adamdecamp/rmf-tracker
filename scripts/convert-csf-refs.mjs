// Rebuilds data/profiles/nist-csf-2.0-informative-references.csv from NIST's CSF 2.0 informative references download:
//   node --experimental-strip-types scripts/convert-csf-refs.mjs <downloaded .xlsx> data/profiles
// The download is the "Download English (xlsx)" link on https://www.nist.gov/cyberframework/informative-references
// (https://csrc.nist.gov/extensions/nudp/services/json/csf/download?olirids=all). Every informative reference of each
// CSF 2.0 Subcategory is kept as listed ("<source>: <reference>"), one row per reference, in NIST's order: identifiers
// only, no text from the referenced documents. After rebuilding, update the SHA-256 and counts in
// data/profiles/manifest.json; a test checks them.
import fs from "node:fs";
import { readXlsx } from "../src/lib/xlsx-read-core.ts";

const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node --experimental-strip-types scripts/convert-csf-refs.mjs <download.xlsx> <output folder>"); process.exit(1); }
const core = readXlsx(fs.readFileSync(file)).find((s) => s.name === "CSF 2.0");
if (!core) { console.error('No "CSF 2.0" sheet: is this the CSF 2.0 informative references download?'); process.exit(1); }
const header = core.rows.findIndex((r) => String(r[2] ?? "").trim() === "Subcategory");
const refCol = core.rows[header]?.findIndex((c) => String(c ?? "").trim() === "Informative References");
if (header < 0 || refCol < 0) { console.error("Subcategory or Informative References column not found."); process.exit(1); }
const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const rows = [], seen = new Set();
for (const r of core.rows.slice(header + 1)) {
  const id = /^([A-Z]{2}\.[A-Z]{2}-\d{2}):/.exec(String(r[2] ?? "").trim())?.[1];
  if (!id) continue;
  for (const line of String(r[refCol] ?? "").split(/\r?\n/)) {
    const t = line.trim(), i = t.indexOf(": ");
    if (i <= 0) continue;
    const source = t.slice(0, i).trim(), ref = t.slice(i + 2).replace(/\s+/g, " ").replace(/,$/, "").trim();
    const k = `${id}|${source}|${ref}`;
    if (!ref || seen.has(k)) continue;
    seen.add(k); rows.push([id, source, ref]);
  }
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/nist-csf-2.0-informative-references.csv`, ["CSF 2.0 Subcategory,Source,Reference", ...rows.map((r) => r.map(q).join(","))].join("\r\n") + "\r\n");
const by = new Map(); for (const r of rows) by.set(r[1], (by.get(r[1]) ?? 0) + 1);
console.log(`${rows.length} references for ${new Set(rows.map((r) => r[0])).size} subcategories from ${by.size} sources`);
console.log(JSON.stringify(Object.fromEntries([...by].sort((a, b) => b[1] - a[1]))));
