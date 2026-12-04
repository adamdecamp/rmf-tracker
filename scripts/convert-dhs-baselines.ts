// Rebuilds data/dhs/dhs-4300a-attachment-cc.json from DHS's official workbook:
//   node --experimental-strip-types scripts/convert-dhs-baselines.ts <attachment-cc.xlsx> data/dhs
// The workbook is "4300A ITSSP SS Attachment CC NIST 800-53r5 Control Baselines and ODPs.xlsx", listed on
// https://www.dhs.gov/publication/dhs-4300a-sensitive-systems-handbook (05/31/2023) at
//   https://www.dhs.gov/sites/default/files/2023-06/4300A%20ITSSP%20SS%20Attachment%20CC%20NIST%20800-53r5%20Control%20Baselines%20and%20ODPs.xlsx
// It holds DHS's Low, Moderate and High baselines of NIST SP 800-53 Rev. 5 controls, one sheet each, with the values DHS
// sets for organization-defined parameters (ODPs); the "core" controls DHS assesses every year; and a sheet of controls
// DHS removed from a baseline, with why. Output keeps DHS's words; only line endings and blank cells are tidied, and IDs
// are written the way the rest of RAMP writes them (AC-2 (3) is ac-2.3).
import fs from "node:fs";
import crypto from "node:crypto";
import { readXlsx } from "../src/lib/xlsx-read-core.ts";

const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node --experimental-strip-types scripts/convert-dhs-baselines.ts <attachment-cc.xlsx> <output folder>"); process.exit(1); }
const buf = fs.readFileSync(file);
const sheets = readXlsx(buf);
const sheet = (name: string) => { const s = sheets.find((x) => x.name === name); if (!s) throw new Error(`No sheet "${name}" in the workbook.`); return s.rows; };

/** "AC-04 (08)", "AC-2 (3)", "IR-4(4)", "AC-01" → "ac-4.8", "ac-2.3", "ir-4.4", "ac-1". */
export function controlId(raw: string): string | null {
  const m = /^([A-Za-z]{2})-0*(\d+)\s*(?:\(\s*0*(\d+)\s*\))?$/.exec(raw.trim());
  return m ? `${m[1].toLowerCase()}-${m[2]}${m[3] ? `.${m[3]}` : ""}` : null;
}
/** A cell as DHS wrote it: Windows line endings made plain, trailing spaces trimmed; blanks and the "0" placeholder dropped. */
const cell = (v: string | undefined) => { const t = (v ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim(); return t && t !== "0" ? t : undefined; };

const problems: string[] = [];
type Detail = { assign?: string; values?: string; tier1?: string };
function level(name: string, cols: { assign?: string; values?: string; tier1: string }) {
  const rows = sheet(name);
  const hi = rows.findIndex((r) => r.some((c) => /^SORT ID/.test(c.trim())));
  const head = rows[hi].map((c) => c.replace(/\s+/g, " ").trim());
  const at = (h: string) => { const i = head.findIndex((c) => c.startsWith(h)); if (i < 0) throw new Error(`${name}: no "${h}" column`); return i; };
  // The sort ID column is complete; the ID column is missing or shifted on a few rows (AC-4 (8), AC-4 (21), IR-4 (4)).
  const sortCol = at("SORT ID");
  const c = { assign: cols.assign ? at(cols.assign) : -1, values: cols.values ? at(cols.values) : -1, tier1: at(cols.tier1) };
  const ids: string[] = [], details: Record<string, Detail> = {};
  for (const r of rows.slice(hi + 1)) {
    const raw = (r[sortCol] ?? "").trim();
    if (!raw) { if (r.some((x) => x.trim())) problems.push(`${name}: a row without a sort ID: ${r.filter((x) => x.trim()).join(" | ").slice(0, 80)}`); continue; }
    const id = controlId(raw);
    if (!id) { problems.push(`${name}: unreadable control ID "${raw}"`); continue; }
    if (ids.includes(id)) { problems.push(`${name}: ${id} listed twice`); continue; }
    ids.push(id);
    // A shifted row (IR-4 (4) on the High sheet) has the control's description where the DHS columns would be; only
    // the Tier 1 column, which holds the ODP text on that row as on the others, is read from it.
    const shifted = !controlId(r[sortCol + 2] ?? "") && /^[A-Z]{2}-\d/.test(raw) && (r[sortCol + 1] ?? "").includes("|");
    const d: Detail = {};
    if (c.assign >= 0 && !shifted && cell(r[c.assign])) d.assign = cell(r[c.assign]);
    if (c.values >= 0 && !shifted && cell(r[c.values])) d.values = cell(r[c.values]);
    if (cell(r[c.tier1])) d.tier1 = cell(r[c.tier1]);
    if (Object.keys(d).length) details[id] = d;
  }
  return { ids, details, columns: head };
}

const TIER1 = "Proposed (new or modified) DHS TIER 1 ODP";
const high = level("High Baseline Controls", { assign: "DHS-Defined Assignment / Selection Parameters", values: "DHS-Defined Values for NIST Controls", tier1: TIER1 });
const moderate = level("Moderate Baseline Controls", { tier1: TIER1 });
const low = level("Low Baseline Controls", { tier1: TIER1 });

// Core controls: assessed and reviewed every year, with DHS's justification.
const coreRows = sheet("800-53r5 CORE CONTROLS");
const core: { id: string; justification?: string }[] = [];
for (const r of coreRows.slice(1)) {
  const raw = (r[0] ?? "").trim();
  if (!raw) continue;
  const id = controlId(raw);
  if (!id) { problems.push(`Core controls: unreadable control ID "${raw}"`); continue; }
  core.push({ id, ...(cell(r[3]) ? { justification: cell(r[3]) } : {}) });
}

// Controls DHS took out of (or put into) a baseline, with why.
const changes: { removed?: string; added?: string; justification?: string }[] = [];
for (const r of sheet("Baseline Removal Justifications").slice(1)) {
  const rem = cell(r[0]), add = cell(r[1]), why = cell(r[2]);
  if (!rem && !add) continue;
  const id = (v?: string) => (v ? controlId(v.replace(/\(/, " (")) ?? (problems.push(`Removal justifications: unreadable control ID "${v}"`), undefined) : undefined);
  changes.push({ ...(rem ? { removed: id(rem) } : {}), ...(add ? { added: id(add) } : {}), ...(why ? { justification: why } : {}) });
}

const data = {
  source: {
    publisher: "U.S. Department of Homeland Security",
    title: "DHS 4300A Information Technology System Security Program, Sensitive Systems, Attachment CC: NIST 800-53r5 Control Baselines and ODPs",
    url: "https://www.dhs.gov/sites/default/files/2023-06/4300A%20ITSSP%20SS%20Attachment%20CC%20NIST%20800-53r5%20Control%20Baselines%20and%20ODPs.xlsx",
    listed: "2023-05-31",
    downloaded: "2026-12-04",
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    bytes: buf.length,
  },
  notice: "DHS's baselines and parameter values from Attachment CC to DHS 4300A, as the workbook gives them. DHS labels its parameter column \"Proposed (new or modified) DHS TIER 1 ODP\". Check with your Component CISO office for the values in force.",
  columns: { assign: "DHS-Defined Assignment / Selection Parameters", values: "DHS-Defined Values for NIST Controls", tier1: TIER1 },
  baselines: { low: low.ids, moderate: moderate.ids, high: high.ids },
  details: { low: low.details, moderate: moderate.details, high: high.details },
  core,
  changes,
};
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/dhs-4300a-attachment-cc.json`, JSON.stringify(data, null, 1) + "\n");
console.log(`Low ${low.ids.length}, Moderate ${moderate.ids.length}, High ${high.ids.length} controls; values for ${Object.keys(low.details).length} / ${Object.keys(moderate.details).length} / ${Object.keys(high.details).length}; ${core.length} core controls; ${changes.length} baseline changes.`);
if (problems.length) { console.log("Check:"); for (const p of problems) console.log("  " + p); }
