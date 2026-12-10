// Rebuilds the bundled NIST SP 800-161 Rev. 1 profile in data/profiles from NIST's official PDF of the publication:
//   node scripts/convert-nist-sp800-161r1.mjs <NIST.SP.800-161r1-upd1.pdf> data/profiles
// The PDF is "NIST Special Publication 800-161r1-upd1, Cybersecurity Supply Chain Risk Management Practices for
// Systems and Organizations" (May 2022, Update 1 of November 2024):
//   https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-161r1-upd1.pdf (DOI 10.6028/NIST.SP.800-161r1-upd1)
// scripts/pdf-tagged.mjs reads its text, headings and table cells (with their x positions).
//
// The profile is Appendix A.2, the C-SCRM security controls: each SP 800-53 Rev. 5 family NIST covers as a heading
// (with NIST's introduction to it), and each control and control enhancement NIST lists as a requirement, with its
// 800-53 ID (AC-3, AC-3(8)). NIST's own C-SCRM controls and enhancements keep NIST's IDs (MA-8, SR-13, AT-3(6),
// CM-8(10), IR-1(1)). Titles are 800-53's names (from data/oscal); the text is NIST's Supplemental C-SCRM Guidance
// (the 800-53 control text itself isn't repeated: NIST's guidance supplements it), then the levels NIST names (1
// enterprise, 2 mission and business, 3 operational) and, from Appendix B's Table 6, whether the control is in the
// C-SCRM baseline and is a flow-down control. nist-sp800-161r1-references.csv maps each requirement that is an 800-53
// control or enhancement to that control, for mapping suggestions.
//
// Checks, and stops on anything it doesn't expect:
// - Each ID is checked against 800-53 by the enhancement's name. Appendix A misnumbers a few (its CA-2(3) is 800-53's
//   CA-2(2) Specialized Assessments); those take 800-53's ID and say how NIST numbered them.
// - Appendix A and Table 6 are compared. They differ in a few places in the publication itself (Table 6 leaves out
//   AC-6, which Appendix A covers, and marks other levels for PL-10); those are listed in KNOWN, and any other
//   difference stops the script.
import fs from "node:fs";
import { pdfBlocks, pdfLines, joinLines } from "./pdf-tagged.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-nist-sp800-161r1.mjs <NIST.SP.800-161r1-upd1.pdf> <output folder>"); process.exit(1); }
const B = pdfBlocks(pdf);
const text = (b) => joinLines(b.lines);
if (!B.some((b) => /800-161r1-upd1/.test(text(b)))) { console.error("This doesn't look like NIST SP 800-161 Rev. 1 Update 1."); process.exit(1); }
const problems = [];
const at = (re, from = 0) => B.findIndex((b, i) => i >= from && /^H/.test(b.tag) && re.test(text(b)));

// ---- Table 6 (Appendix B): ID, name, then "x" cells under C-SCRM Baseline, Flow Down Control, Levels 1 2 3 ----
const tb = at(/^Appendix B\. C-SCRM Control Summary$/), te = at(/^Appendix C\./, tb + 1);
if (tb < 0 || te < 0) problems.push("Couldn't find Appendix B.");
const cells = B.slice(tb, te).filter((b) => b.size <= 10);
const col = (label) => cells.find((b) => text(b) === label)?.x;
const COLS = { baseline: col("Baseline"), flow: col("Down"), 1: col("1"), 2: col("2"), 3: col("3") };
if (Object.values(COLS).some((v) => v === undefined)) problems.push(`Table 6 columns not found: ${JSON.stringify(COLS)}`);
const table = new Map();
let row = null;
const CTL = /^\*?([A-Z]{2}-\d+) ?(\(\d+\))?\*?$/;
for (const c of cells) {
  const t = text(c), m = CTL.exec(t);
  if (m) { const id = m[1] + (m[2] ?? ""); row = { id, name: "", marks: new Set() }; table.set(id, row); continue; }
  if (!row) continue;
  if (t === "x") { const [k] = Object.entries(COLS).sort((a, b) => Math.abs(a[1] - c.x) - Math.abs(b[1] - c.x)); row.marks.add(k[0]); continue; }
  if (/^Table \d|^Levels$|^Control$|^Identifier$|^C-SCRM$|^Baseline$|^Flow$|^Down$|^[123]$|^Control \(or/.test(t)) continue;
  row.name = row.name ? `${row.name} ${t}` : t;
}

// ---- Appendix A.2: families, controls, enhancements ----
// Read as the pages show it, line by line (pdfLines): this PDF tags each citation ([FIPS200], [SP80053r5]) as a
// Reference drawn after its paragraph, so its blocks have sentences in pieces. A gap of more than one and a half
// lines starts a paragraph; a page break doesn't.
const a2 = at(/^A\.2\. C-SCRM Security Controls$/), aEnd = tb;
const lines = pdfLines(pdf).filter((l) => l.size >= 11 && l.page >= B[a2].page && l.page <= B[aEnd].page);
const start = lines.findIndex((l) => /^A\.2\. C-SCRM Security Controls$/.test(l.text)), stop = lines.findIndex((l) => /^Appendix B\. C-SCRM Control Summary$/.test(l.text));
if (start < 0 || stop < 0) problems.push("Couldn't find Appendix A.2 in the page text.");
const FAM = /^A\.2\.\d+\. FAMILY: (.+)$/;
const HEAD = /^([A-Z]{2})- ?(\d+) +([A-Z][A-Z0-9 ,’'()\/—–-]+)$/, ENH = /^\((\d+)\) *([A-Z].*\|.*)$/;
const CAPS = /^[A-Z0-9 ,’'()|\/—–-]+$/;
const rows = [], fams = [];
let fam = null, cur = null;
const addText = (t, newPara) => {
  const target = cur ?? fam; if (!target) return;
  if (!target.paras.length || newPara) target.paras.push(t);
  else { const p = target.paras.at(-1); target.paras[target.paras.length - 1] = /\S-$/.test(p) ? p + t : `${p} ${t}`; }
};
const close = () => { if (cur) { rows.push(cur); cur = null; } };
const body = lines.slice(start + 1, stop);
for (let k = 0; k < body.length; k++) {
  const l = body[k], prev = body[k - 1];
  let t = l.text;
  const newPara = !!prev && (prev.page === l.page ? prev.y - l.y > l.size * 1.5 : /^([a-z]|[ivx]+|\d+)\. /.test(t));
  const f = FAM.exec(t);
  if (f) {
    // A long family name wraps (PERSONALLY IDENTIFIABLE INFORMATION PROCESSING AND / TRANSPARENCY).
    while (k + 1 < body.length && CAPS.test(body[k + 1].text) && !HEAD.test(body[k + 1].text)) t += ` ${body[++k].text}`;
    close(); fam = { name: FAM.exec(t)[1], paras: [], id: null }; fams.push(fam); continue;
  }
  const h = l.x < 90 ? HEAD.exec(t) : null;
  if (h && fam) { close(); cur = { id: `${h[1]}-${h[2]}`, heading: h[3].replace(/ \(NEW\)$/, ""), paras: [], levels: null, fam }; fam.id ??= h[1]; continue; }
  const e = ENH.exec(t);
  if (e && cur) {
    // An enhancement heading may wrap: the next line in capitals without "Supplemental" continues it.
    while (k + 1 < body.length && CAPS.test(body[k + 1].text) && !/^Supplemental/.test(body[k + 1].text)) t += ` ${body[++k].text}`;
    const base = cur.id.replace(/\(\d+\)$/, "");
    close(); cur = { id: `${base}(${e[1]})`, heading: ENH.exec(t)[2].replace(/- /g, "-"), paras: [], levels: null, fam };
    continue;
  }
  if (/^Control Enhancements?(\(s\))? ?:$/.test(t)) continue;
  const lv = /^Level\(s\) ?: *(.+)$/i.exec(t);
  if (lv && cur) { cur.levels = lv[1].trim(); continue; }
  const sg = /^Supplemental C-\s?SCRM Guidance ?: *(.*)$/.exec(t);
  if (sg) { addText(sg[1], true); continue; }
  addText(t, newPara);
}
close();

// ---- Check IDs against the SP 800-53 Rev. 5 catalog (data/oscal), by the enhancement's name ----
// Appendix A misnumbers a few enhancements (it has CA-2(3) and CA-2(4) for 800-53's CA-2(2) Specialized Assessments
// and CA-2(3) Leveraging Results from External Organizations). Where a heading's name is another enhancement's in the
// same control, the requirement takes 800-53's ID, and its text says how NIST numbered it.
const cat = new Map();
const walk = (cs, base) => { for (const x of cs ?? []) { const id = x.props?.find((p) => p.name === "label" && !p.class)?.value; cat.set(id, { name: base ? `${base} | ${x.title}` : x.title, withdrawn: x.props?.some((p) => p.name === "status" && p.value === "withdrawn") }); walk(x.controls, x.title); } };
const groups = new Map();
for (const g of JSON.parse(fs.readFileSync(new URL("../data/oscal/NIST_SP-800-53_rev5_catalog.json", import.meta.url))).catalog.groups) { groups.set(g.id.toUpperCase(), g.title); walk(g.controls); }
const norm = (s) => s.split("|").at(-1).toLowerCase().replace(/[^a-z0-9]/g, "");
const notes = [];
// NIST's own C-SCRM controls and enhancements, not in SP 800-53 Rev. 5.
const NIST_OWN = new Set(["MA-8", "SR-13", "AT-3(6)", "CM-8(10)", "IR-1(1)"]);
for (const r of rows) {
  const m = /^(.+)\((\d+)\)$/.exec(r.id);
  if (!m) { if (!cat.has(r.id) && !NIST_OWN.has(r.id)) problems.push(`${r.id}: not in SP 800-53 Rev. 5`); continue; }
  if (NIST_OWN.has(r.id) || (cat.has(r.id) && norm(cat.get(r.id).name) === norm(r.heading))) continue;
  const hit = [...cat].find(([id, c]) => id.startsWith(`${m[1]}(`) && norm(c.name) === norm(r.heading));
  if (hit) { notes.push(`${r.id} is ${hit[0]} (${hit[1].name})`); r.nistId = r.id; r.id = hit[0]; }
  else if (!cat.has(r.id)) problems.push(`${r.id}: not in SP 800-53 Rev. 5 (${r.heading})`);
  else notes.push(`${r.id}: Appendix A names it "${r.heading}", 800-53 "${cat.get(r.id).name}"`);
}

// A level line after a control's last enhancement, where neither the control nor its other enhancements has one,
// covers them all (AT-2).
for (const r of rows) {
  if (r.levels) continue;
  const base = r.id.replace(/\(\d+\)$/, ""), group = rows.filter((x) => x.id === base || x.id.startsWith(`${base}(`));
  const last = group.at(-1);
  if (last.levels && group.slice(0, -1).every((x) => !x.levels || x.sharedLevels)) { r.levels = last.levels; r.sharedLevels = true; }
}

// ---- Check against Table 6, and write ----
// Table 6 lists SA-11(2) by its withdrawn Rev. 4 ID, SA-15(4).
if (table.has("SA-15(4)") && !table.has("SA-11(2)")) { table.set("SA-11(2)", table.get("SA-15(4)")); table.delete("SA-15(4)"); notes.push("Table 6's SA-15(4) is SA-11(2)"); }
// Differences between Appendix A and Table 6 that are NIST's, not this script's. Anything else stops the script.
const KNOWN = new Set([
  "AC-6: in Appendix A, not in Table 6", "AT-2: in Appendix A, not in Table 6", "CA-7: in Appendix A, not in Table 6",
  "IR-1(1): in Appendix A, not in Table 6", "IR-4: in Appendix A, not in Table 6", "IR-6: in Appendix A, not in Table 6",
  "IR-7: in Appendix A, not in Table 6", "MA-2: in Appendix A, not in Table 6", "SA-9: in Appendix A, not in Table 6",
  "SC-5: in Appendix A, not in Table 6", "SC-37: in Appendix A, not in Table 6", "SI-7(14): in Table 6, not in Appendix A",
  "AT-3: no levels", "CP-3(1): Appendix A says levels 3, Table 6 marks 2, 3", "PL-10: Appendix A says levels 1, 2, Table 6 marks 2, 3",
]);
const diffs = [];
const ids = new Set(rows.map((r) => r.id));
for (const r of rows) {
  if (!table.has(r.id)) diffs.push(`${r.id}: in Appendix A, not in Table 6`);
  if (!r.paras.length) problems.push(`${r.id}: no guidance`);
  if (!r.levels && !/provided in the control enhancements|see the control enhancements/i.test(r.paras.join(" "))) diffs.push(`${r.id}: no levels`);
}
for (const id of table.keys()) if (!ids.has(id)) diffs.push(`${id}: in Table 6, not in Appendix A`);
const seen = new Set(); for (const r of rows) { if (seen.has(r.id)) problems.push(`${r.id}: twice`); seen.add(r.id); }
const title = (s) => s.toLowerCase().replace(/(^|[\s(|—/-])([a-z])/g, (_, p, c) => p + c.toUpperCase())
  .replace(/ (And|Or|Of|For|The|To|In|With|On) /g, (w) => w.toLowerCase()).replace(/\bC-Scrm\b/g, "C-SCRM").replace(/\bSboms\b/g, "SBOMs");
const out2 = [];
for (const f of fams) {
  if (!f.id) { problems.push(`Family ${f.name}: no controls`); continue; }
  // The family's name as 800-53 gives it (Appendix A has it in capitals); a check that it's the same family.
  const gname = groups.get(f.id);
  if (!gname || norm(gname) !== norm(f.name)) problems.push(`Family ${f.name}: 800-53 names ${f.id} "${gname}"`);
  out2.push([f.id, "", gname ?? title(f.name), f.paras.join("\n"), "Domain"]);
  for (const r of rows.filter((x) => x.fam === f)) {
    const t = table.get(r.id), marks = t?.marks ?? new Set();
    const facts = [...(r.levels ? [`Level(s): ${r.levels}`] : []), `C-SCRM baseline: ${marks.has("baseline") ? "yes" : "no"}`, `Flow-down control: ${marks.has("flow") ? "yes" : "no"}`];
    const tl = ["1", "2", "3"].filter((k) => marks.has(k)).join(", ");
    if (t && r.levels && tl !== r.levels.replace(/\s/g, "").split(",").join(", ")) diffs.push(`${r.id}: Appendix A says levels ${r.levels}, Table 6 marks ${tl || "none"}`);
    if (r.nistId) facts.push(`NIST's Appendix A numbers this control enhancement ${r.nistId}.`);
    out2.push([r.id, f.id, cat.get(r.id)?.name ?? (t?.name || title(r.heading)), `${r.paras.join("\n")}\n\n${facts.join("\n")}`, "Requirement"]);
  }
}
const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const file = `${out}/nist-sp800-161r1.csv`;
fs.writeFileSync(file, ["ID,Parent,Title,Text,Type", ...out2.map((r) => r.map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n");
// Each control or enhancement that is 800-53's maps to itself, so a system's 800-53 controls are suggested for it.
const refs = out2.filter((r) => r[4] === "Requirement" && cat.has(r[0]) && !NIST_OWN.has(r[0])).map((r) => [r[0], "SP 800-53 Rev 5.2.0", r[0]]);
fs.writeFileSync(`${out}/nist-sp800-161r1-references.csv`, ["SP 800-161r1 control,Source,Reference", ...refs.map((r) => r.map(q).join(","))].join("\r\n") + "\r\n");
const reqs = out2.filter((r) => r[4] === "Requirement");
console.log(`${refs.length} references to SP 800-53 Rev. 5`);
console.log(`${file}: ${fams.length} families, ${reqs.length} controls and enhancements (${[...table.values()].filter((t) => t.marks.has("baseline")).length} in the C-SCRM baseline, ${[...table.values()].filter((t) => t.marks.has("flow")).length} flow-down)`);
for (const d of diffs) if (!KNOWN.has(d)) problems.push(d);
for (const k of KNOWN) if (!diffs.includes(k)) problems.push(`Expected NIST difference not found: ${k}`);
if (notes.length) { console.log(`Renumbered or renamed (${notes.length}):`); for (const n of notes) console.log("  " + n); }
if (problems.length) { console.log(`Check (${problems.length}):`); for (const p of problems.slice(0, 40)) console.log("  " + p); process.exitCode = 1; }
