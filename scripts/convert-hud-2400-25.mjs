// Rebuilds the bundled HUD Handbook 2400.25 profile in data/profiles from HUD's PDF of the handbook:
//   node scripts/convert-hud-2400-25.mjs 240025CIOH.pdf data/profiles
// The PDF is https://www.hud.gov/sites/dfiles/OCHCO/documents/240025CIOH.pdf, HUD Handbook 2400.25 Rev. 5.0, HUD IT
// Security Policy (8/5/2020). It is read with poppler's pdftotext -layout (poppler-utils), one line at a time, with
// each page's running header ("8/5/2020", "The Department of Housing and Urban Development", "HUD IT Security
// Policy", "HUD Handbook 2400.25 Rev. 5.0") and page number left out.
// Section 6 (Policy) gives, for each NIST control family, an overview, a lead-in ("HUD's access control program, at a
// minimum, shall:") and numbered policy statements 1) 2) …. The profile is Section 6: one heading per family, under
// the family's own heading ("Access Control Family"), whose text is its overview and lead-in, over its statements as
// requirements ("Access Control Family 1)"). The handbook numbers no other requirements; Sections 1 to 5 and 7 to 10
// (introduction, roles, definitions, references) are left out, as is the more detailed HUD Security and Privacy
// Control Catalog the handbook points to.
// The handbook prints 4) twice under System and Services Acquisition; the second stays in the first's text.
// Checks: the families are the 20 the handbook lists, each family's statements run 1), 2) … with none elsewhere,
// every letter and digit of Section 6 lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { families: 20, rows: 120, requirements: 100 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-hud-2400-25.mjs <240025CIOH.pdf> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8");
const problems = [];
if (!/HUD Handbook 2400\.25 Rev\. 5\.0/.test(raw) || !/8\/5\/2020/.test(raw)) problems.push("This isn't HUD Handbook 2400.25 Rev. 5.0 of 8/5/2020.");
const FURNITURE = [/^8\/5\/2020$/, /^The Department of Housing and Urban Development$/, /^HUD IT Security Policy$/, /^HUD Handbook 2400\.25 Rev\. 5\.0$/, /^[ivx]+$/, /^\d{1,2}$/];
const lines = raw.replace(/\f/g, "\n").split("\n").map((l) => l.trim()).filter((l) => l && !FURNITURE.some((re) => re.test(l)));
const from = lines.findLastIndex((l) => /^6\.\s+Policy$/.test(l)), to = lines.findLastIndex((l) => /^7\.\s+Roles and Responsibilities$/.test(l));
if (from < 0 || to < from) { console.error("Section 6 not found."); process.exit(1); }
const body = lines.slice(from + 1, to);

const rows = [];
let fam = null, cur = null, n = 0, intro = [];
const REPEATED = ["System and Services Acquisition Control Family 4)"], repeated = [];
const FAMILY = /^([A-Z][A-Za-z,]*(?: [A-Za-z,]+)*?) (?:Control )?Family$/;
const NUM = /^(\d+)\)\s+(.*)$/;
for (const l of body) {
  if (FAMILY.test(l)) {
    fam = { id: l, parent: "", title: l, lines: [], type: "Domain" };
    rows.push(fam); cur = null; n = 0;
    continue;
  }
  const m = NUM.exec(l);
  // The handbook numbers two System and Services Acquisition statements 4). IDs must be unique, so the second stays in
  // the text of the first, as its own line, numbered as printed.
  if (m && fam && Number(m[1]) === n && REPEATED.includes(`${fam.id} ${n})`)) { cur.lines.push(`\n${l}`); repeated.push(`${fam.id} ${n})`); continue; }
  if (m && fam) {
    if (Number(m[1]) !== n + 1) problems.push(`${fam.id}: ${m[1]}) after ${n})`);
    n = Number(m[1]);
    cur = { id: `${fam.id} ${n})`, parent: fam.id, title: "", lines: [m[2]], type: "Requirement" };
    rows.push(cur);
    continue;
  }
  if (!fam) { intro.push(l); continue; }
  if (cur) { cur.lines.push(l); continue; }
  fam.lines.push(l);
}
// Wrapped lines join with a space; a paragraph in a family's overview ends with a full stop or a colon, and the next
// line then starts a new one.
const join = (ls) => ls.reduce((acc, l) => (!acc ? l : l.startsWith("\n") ? acc + l : /[.:?]$/.test(acc) && /^[A-Z“"]/.test(l) ? `${acc}\n${l}` : /\S-$/.test(acc) && /^[a-z]/.test(l) ? acc + l : `${acc} ${l}`), "");
for (const r of rows) { r.text = join(r.lines); delete r.lines; }
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const got = an(intro.join("") + rows.map((r) => (r.type === "Domain" ? r.title + r.text : r.id.replace(/^.* (\d+)\)$/, "$1") + r.text.replace(/\n(\d+)\) /g, "$1"))).join(""));
if (got !== an(body.join(""))) {
  const b = an(body.join("")); let i = 0; while (i < got.length && got[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${got.slice(i, i + 60)}" vs PDF "${b.slice(i, i + 60)}".`);
}
if (repeated.join() !== REPEATED.join()) problems.push(`Repeated numbers: ${repeated.join(", ")}.`);
for (const r of rows) if (r.type === "Domain" && !rows.some((x) => x.parent === r.id)) problems.push(`${r.id} has no statements.`);
const fams = rows.filter((r) => !r.parent).length, reqs = rows.filter((r) => r.type === "Requirement").length;
if (fams !== COUNTS.families || rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${fams} families, ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.families}, ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "hud-2400-25-rev5.csv"), csv(rows));
console.log(`hud-2400-25-rev5.csv: ${fams} families, ${rows.length} rows, ${reqs} requirements.`);
