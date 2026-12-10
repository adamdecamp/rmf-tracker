// Rebuilds the bundled NIST SP 800-137A profile in data/profiles from NIST's Element Catalog workbook:
//   node --experimental-strip-types scripts/convert-nist-sp800-137a.ts <sp800-137a-element-catalog.xlsx> data/profiles
// The workbook is NIST's supplementary file to SP 800-137A, Assessing Information Security Continuous Monitoring (ISCM)
// Programs (May 2020), "the mechanism by which the SP 800-137A assessment elements are formally published":
//   https://csrc.nist.gov/files/pubs/sp/800/137/a/final/docs/sp800-137a-element-catalog.xlsx
// Its Catalog sheet has a row per assessment element (1-001 … 6-0xx; the first digit is the ISCM process step).
// Output is RAMP's profile import sheet (ID, Parent, Title, Text, Type): the six ISCM process steps as headings (named
// as SP 800-137A names them), each element as a requirement, titled with the organizational levels it applies to
// (and marked where NISTIR 8212 counts it critical), its text NIST's element statement followed by NIST's assessment
// procedure (objective, methods and objects). NIST's discussion, rationale, sources and chains are left out. Stops on an
// ID it can't read, a duplicate, an unknown level or step. After rebuilding, update the SHA-256 in
// data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import { readXlsx } from "../src/lib/xlsx-read-core.ts";

const [file, out] = process.argv.slice(2);
if (!file || !out) { console.error("usage: convert-nist-sp800-137a.ts <element-catalog.xlsx> <output folder>"); process.exit(2); }
const cat = readXlsx(fs.readFileSync(file)).find((s) => s.name === "Catalog");
if (!cat) throw new Error("No Catalog sheet: this doesn't look like NIST's SP 800-137A Element Catalog.");
const [head, ...rows] = cat.rows;
const col = (n: string) => { const i = head.findIndex((h) => h.trim() === n); if (i < 0) throw new Error(`No "${n}" column.`); return i; };
const K = { id: col("ID"), text: col("Assessment Element Text"), level: col("Level"), proc: col("Assessment Procedure"), crit: col("Critical Element in NISTIR 8212 / ISCMAx Tool?") };

const STEPS: Record<string, string> = {
  "1": "Define ISCM Strategy (Define)", "2": "Establish ISCM Program (Establish)", "3": "Implement ISCM Program (Implement)",
  "4": "Analyze ISCM Data and Report Findings (Analyze/Report)", "5": "Respond to ISCM Findings (Respond)", "6": "Review and Update ISCM Program and Strategy (Review/Update)",
};
const LEVELS: Record<string, string> = { L1: "Level 1", L3: "Level 3", L12: "Levels 1 and 2", L123: "Levels 1, 2 and 3" };
// Excel's escaped carriage returns (_x000D_) and real ones go; line breaks stay; trailing spaces on each line go.
const clean = (s: string) => (s ?? "").replace(/_x000D_/g, "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();

const out2: string[][] = [], seen = new Set<string>();
for (const step of Object.keys(STEPS)) out2.push([step, "", STEPS[step], "", "Domain"]);
const els = rows.filter((r) => r && (r[K.id] ?? "").trim()).map((r) => {
  const id = r[K.id].trim(), m = /^([1-6])-\d{3}[a-z]?$/.exec(id);
  if (!m) throw new Error(`Can't read the element ID "${id}".`);
  if (seen.has(id)) throw new Error(`Element ${id} appears twice.`); seen.add(id);
  const lv = LEVELS[r[K.level].trim()]; if (!lv) throw new Error(`${id}: unknown level "${r[K.level]}".`);
  const crit = /^y/i.test((r[K.crit] ?? "").trim());
  return { id, step: m[1], row: [id, m[1], crit ? `${lv}; critical element (NISTIR 8212)` : lv, `${clean(r[K.text])}\n\n${clean(r[K.proc])}`, "Requirement"] };
});
els.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
const rowsOut = Object.keys(STEPS).flatMap((s) => [out2.find((r) => r[0] === s)!, ...els.filter((e) => e.step === s).map((e) => e.row)]);

const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const dest = `${out}/nist-sp800-137a.csv`;
fs.writeFileSync(dest, ["ID,Parent,Title,Text,Type", ...rowsOut.map((r) => r.map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n");
console.log(`${dest}: 6 process steps, ${els.length} assessment elements (${els.filter((e) => /critical/.test(e.row[2])).length} critical)`);
for (const s of Object.keys(STEPS)) console.log(`  ${s} ${STEPS[s]}: ${els.filter((e) => e.step === s).length}`);
