// Converts CMS's Acceptable Risk Safeguards (ARS) workbook into data/cms/cms-ars-<version>.json.
//   node --experimental-strip-types scripts/convert-cms-ars.ts <acceptable-risk-safeguards-5-2.xlsx> data/cms
// The workbook (cms.gov, linked from security.cms.gov's ARS page) has one sheet: a row per SP 800-53 Rev. 5 control or
// enhancement ("AC-02(01)") and a row per statement part ("AC-02(01)a"). Control rows carry CMS's statement, with CMS's
// values for each level marked 🄻 (Low), 🄼 (Moderate), 🄷 (High) and 🅅 (HVA); the review and assessment frequencies;
// "CMS Baseline", naming the levels whose baseline selects the control (Low, Moderate, High), HVA for the High Value
// Asset overlay, or Supplemental; and the HVA overlay's own wording where it differs. A part row is kept only where it
// adds something: text the control's statement doesn't contain (some carry CMS's level values, as AC-02 j. does), or a
// baseline of its own. Stops on an ID it can't read, a duplicate control or part, or an unknown baseline word.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readXlsx } from "../src/lib/xlsx-read-core.ts";

const [file, outDir] = process.argv.slice(2);
if (!file || !outDir) { console.error("usage: convert-cms-ars.ts <xlsx> <out-dir>"); process.exit(2); }
const buf = fs.readFileSync(file);
const sheets = readXlsx(buf);
if (sheets.length !== 1) throw new Error(`Expected one sheet, found ${sheets.map((s) => s.name).join(", ")}.`);
const version = sheets[0].name.match(/^ARS (\d+\.\d+)$/)?.[1];
if (!version) throw new Error(`Sheet "${sheets[0].name}" doesn't name an ARS version.`);
const [head, ...rows] = sheets[0].rows;
const col = (n: string) => { const i = head.findIndex((h) => h.trim() === n); if (i < 0) throw new Error(`No "${n}" column.`); return i; };
const K = { id: col("Control Number"), name: col("Control Name"), stmt: col("Control Statement"), review: col("Control Review Frequency"),
  assess: col("Assessment Frequency"), base: col("CMS Baseline"), mac: col("MAC ARS"), hva: col("HVA Overlay") };
const cell = (v: string | undefined) => (v ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const one = (v: string | undefined) => cell(v).replace(/\s+/g, " ");

type Part = { part: string; text?: string; levels?: string[] };
type Control = { title: string; statement: string; review?: string; assess?: string; levels: string[]; mac?: string; hva?: string; parts?: Part[] };
const controls: Record<string, Control> = {};
const problems: string[] = [];
const WORDS = new Set(["low", "moderate", "high", "hva", "supplemental"]);
let parts = 0, kept = 0;
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
for (const r of rows) {
  const raw = one(r[K.id]);
  if (!raw) { if (r.some((c) => c?.trim())) problems.push(`A row with no control number: ${one(r[K.name])}`); continue; }
  // "AC-02(01)" and, where CMS left out the hyphen, "MA04(04)".
  const m = raw.match(/^([A-Z]{2})-?(\d{1,2})(?:\((\d{1,2})\))?([a-z])?$/);
  if (!m) { problems.push(`Unreadable control number "${raw}"`); continue; }
  const id = `${m[1].toLowerCase()}-${Number(m[2])}${m[3] ? "." + Number(m[3]) : ""}`;
  const words = one(r[K.base]).toLowerCase().split(" ").filter(Boolean);
  for (const w of words) if (!WORDS.has(w)) problems.push(`${raw}: unknown CMS Baseline word "${w}"`);
  if (m[4]) {
    parts++;
    const c = controls[id];
    if (!c) { problems.push(`${raw}: a part before its control`); continue; }
    if (c.parts?.some((p) => p.part === m[4])) { problems.push(`${raw} appears twice`); continue; }
    const text = cell(r[K.stmt]), newText = !!text && !flat(c.statement).includes(flat(text));
    const ownLevels = words.length > 0 && words.join(" ") !== c.levels.join(" ");
    if (newText || ownLevels) { (c.parts ??= []).push({ part: m[4], ...(newText ? { text } : {}), ...(ownLevels ? { levels: words } : {}) }); kept++; }
    continue;
  }
  if (controls[id]) { problems.push(`${raw} appears twice`); continue; }
  const hva = cell(r[K.hva]), stmt = cell(r[K.stmt]);
  controls[id] = { title: one(r[K.name]), statement: stmt, ...(one(r[K.review]) ? { review: one(r[K.review]) } : {}),
    ...(one(r[K.assess]) ? { assess: one(r[K.assess]) } : {}), levels: words,
    ...(one(r[K.mac]) ? { mac: one(r[K.mac]) } : {}), ...(hva && hva !== stmt ? { hva } : {}) };
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const ids = Object.keys(controls);
const pick = (w: string) => ids.filter((id) => controls[id].levels.includes(w));
const noBaseline = ids.filter((id) => !controls[id].levels.length);

const out = {
  source: { publisher: "Centers for Medicare & Medicaid Services (CMS)", title: `CMS Acceptable Risk Safeguards (ARS) ${version}`, version,
    url: "https://www.cms.gov/files/document/acceptable-risk-safeguards-5-2.xlsx", page: "https://security.cms.gov/policy-guidance/cms-acceptable-risk-safeguards-ars",
    lastModified: "2026-06-26", downloaded: "2026-12-04", sha256: crypto.createHash("sha256").update(buf).digest("hex"), bytes: buf.length },
  notice: `CMS's controls, baselines and values from ARS ${version}, as the workbook gives them. Statements carry CMS's values for each level, marked 🄻 Low, 🄼 Moderate, 🄷 High and 🅅 HVA. Check with your CMS ISSO or the ISPG Policy Team for the version in force.`,
  marks: { "🄻": "Low", "🄼": "Moderate", "🄷": "High", "🅅": "HVA" },
  baselines: { low: pick("low"), moderate: pick("moderate"), high: pick("high") },
  hva: pick("hva"),
  supplemental: pick("supplemental"),
  noBaseline,
  controls,
};
fs.mkdirSync(outDir, { recursive: true });
const dest = path.join(outDir, `cms-ars-${version}.json`);
fs.writeFileSync(dest, JSON.stringify(out, null, 1) + "\n");
console.log(`ARS ${version}: ${ids.length} controls (${kept} of ${parts} part rows kept for their own text or baseline); Low ${out.baselines.low.length}, Moderate ${out.baselines.moderate.length}, High ${out.baselines.high.length}, HVA ${out.hva.length}, Supplemental ${out.supplemental.length}, none ${noBaseline.length} (${noBaseline.join(" ")}); ${ids.filter((i) => controls[i].hva).length} with HVA wording -> ${dest}`);
