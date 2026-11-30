// Rebuilds data/profiles/nist-csf-2.0-to-sp800-53r5.csv from NIST's CSF 2.0 informative references download:
//   node --experimental-strip-types scripts/convert-csf-refs.mjs <downloaded .xlsx> data/profiles
// The download is the "Download English (xlsx)" link on https://www.nist.gov/cyberframework/informative-references
// (https://csrc.nist.gov/extensions/nudp/services/json/csf/download?olirids=all). Only the "SP 800-53 Rev 5.2.0"
// references of each CSF 2.0 Subcategory are kept, one row per pair, in NIST's order. After rebuilding, update the
// SHA-256 values in data/profiles/manifest.json; a test checks them.
import fs from "node:fs";
import { readXlsx } from "../src/lib/xlsx-read-core.ts";

const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node --experimental-strip-types scripts/convert-csf-refs.mjs <download.xlsx> <output folder>"); process.exit(1); }
const core = readXlsx(fs.readFileSync(file)).find((s) => s.name === "CSF 2.0");
if (!core) { console.error('No "CSF 2.0" sheet: is this the CSF 2.0 informative references download?'); process.exit(1); }
const header = core.rows.findIndex((r) => String(r[2] ?? "").trim() === "Subcategory");
const refCol = core.rows[header]?.findIndex((c) => String(c ?? "").trim() === "Informative References");
if (header < 0 || refCol < 0) { console.error("Subcategory or Informative References column not found."); process.exit(1); }
const rows = [];
for (const r of core.rows.slice(header + 1)) {
  const id = /^([A-Z]{2}\.[A-Z]{2}-\d{2}):/.exec(String(r[2] ?? "").trim())?.[1];
  if (!id) continue;
  for (const line of String(r[refCol] ?? "").split(/\r?\n/)) {
    const m = /^SP 800-53 Rev 5\.2\.0:\s*(.+)$/.exec(line.trim());
    if (m) rows.push([id, m[1].trim()]);
  }
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/nist-csf-2.0-to-sp800-53r5.csv`, ["CSF 2.0 Subcategory,SP 800-53 Rev 5.2.0", ...rows.map((r) => r.join(","))].join("\r\n") + "\r\n");
console.log(`${rows.length} pairs for ${new Set(rows.map((r) => r[0])).size} subcategories`);
