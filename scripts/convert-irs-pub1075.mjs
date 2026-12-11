// Rebuilds the bundled IRS Publication 1075 profile in data/profiles from the IRS's PDF of the publication:
//   node scripts/convert-irs-pub1075.mjs <p1075.pdf> data/profiles
// The PDF is "Publication 1075 (Rev. 11-2021), Tax Information Security Guidelines for Federal, State and Local
// Agencies", from https://www.irs.gov/pub/irs-pdf/p1075.pdf. Reads it with poppler's pdftotext -layout.
//
// The profile is Section 4.0, NIST 800-53 Security and Privacy Controls: the controls the Office of Safeguards
// requires to protect federal tax information (FTI), with the IRS's own parameter values and requirements.
//   4.1 … 4.20   each control family is a heading ("4.1", Access Control)
//   AC-2         each control is a requirement, with its text as the publication gives it
//   AC-2 CE-1    each control enhancement, under its control, with the publication's own "CE" designation
// A paragraph marked "(IRS-Defined)" is part of its control's text, where the publication puts it. "Supplemental
// Guidance" stays with the item it follows. List items (a., 1., (a)) start a new line; other lines are joined.
// Runs of spaces are closed up. Page numbers are left out. Sections 1 to 3 (the safeguarding program, reporting and the like) and the exhibits
// are left out.
// Checks: each family's controls are in order, every control and enhancement has a title, every non-blank line of
// Section 4 lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { families: 20, controls: 186, enhancements: 190 };
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-irs-pub1075.mjs <p1075.pdf> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8", maxBuffer: 64 << 20 });
const problems = [];
if (!/Publication 1075 \(Rev\. 11-2021\)/.test(raw)) problems.push("This doesn't look like Publication 1075 (Rev. 11-2021).");
const all = raw.split("\n").map((l) => l.replace(/\f/g, ""));
// Section 4 in the body, not the table of contents: from the last "4.1 ACCESS CONTROL" to the last "Exhibit 1 IRC".
const last = (re) => all.reduce((k, l, i) => (re.test(l) ? i : k), -1);
const from = last(/^4\.1 ACCESS CONTROL\s*$/), to = last(/^Exhibit 1 IRC/);
if (from < 0 || to < from) problems.push("Couldn't find Section 4.");
const lines = all.slice(from, to).filter((l) => !/^\s*\d{1,3}\s*$/.test(l));

const FAMILY = /^4\.(\d+) ([A-Z][A-Z ,]+?)\s*$/;
const CONTROL = /^([A-Z]{2})-(\d+):? +(\S.*?)\s*$/;
const CE = /^\s*\((CE-\d+)\):?\s*(.*)$/;
const IRS = /^\s*\(IRS-Defined\):?\s*/;
const LIST = /^\s*(?:[a-z]\.|\d+\.|\([a-z0-9]+\)|•|o )\s/;
const titleCase = (s) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(And|Of|For|The|To|In)\b/g, (w) => w.toLowerCase());

const rows = [];
let fam = null, control = null, cur = null, buf = null, used = 0;
const nonBlank = lines.filter((l) => l.trim()).length;
const push = (item) => { rows.push(item); return item; };
// Adds a line to an item's text: list items and a line after a blank start a new line; others join the line before.
const add = (item, l, fresh) => {
  const t = l.trim().replace(/\s{2,}/g, " ");
  if (!item.parts.length || fresh || LIST.test(l)) item.parts.push(t);
  else {
    const p = item.parts[item.parts.length - 1];
    item.parts[item.parts.length - 1] = p.endsWith("-") ? p + t : `${p} ${t}`;
  }
};
let blank = false;
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (!l.trim()) { blank = true; continue; }
  used++;
  let m;
  if ((m = FAMILY.exec(l))) {
    let title = m[2];
    // "4.15 PERSONALLY IDENTIFIABLE INFORMATION PROCESSING AND" / "TRANSPARENCY"
    if (/ AND$/.test(title) && /^[A-Z ]+$/.test(lines[i + 1] ?? "")) { title += ` ${lines[++i].trim()}`; used++; }
    if (fam && +m[1] !== +fam.id.slice(2) + 1) problems.push(`Family 4.${m[1]} follows ${fam.id}.`);
    fam = push({ id: `4.${m[1]}`, parent: "", title: titleCase(title), parts: [], type: "Domain" });
    control = cur = null; blank = false; continue;
  }
  if ((m = CONTROL.exec(l)) && fam) {
    let title = m[3];
    // A title cut at a line end: "SC-21: Secure Name/Address Resolution Service (Recursive or Caching" / "Resolver)".
    while ((title.match(/\(/g) ?? []).length > (title.match(/\)/g) ?? []).length) { title += ` ${lines[++i].trim()}`; used++; }
    const id = `${m[1]}-${m[2]}`;
    if (control && control.id.startsWith(m[1] + "-") && +m[2] <= +control.id.split("-")[1]) problems.push(`${id} follows ${control.id}.`);
    control = cur = push({ id, parent: fam.id, title: title.trim(), parts: [], type: "Requirement" });
    blank = false; continue;
  }
  if (!control) { if (fam) add(fam, l, blank); else problems.push(`Text before the first family: ${l.trim()}`); blank = false; continue; }
  if ((m = CE.exec(l))) {
    // "(CE-1) Automated System Account Management: Support the management …": the title runs to the first colon.
    let rest = m[2];
    while (!rest.includes(":") && lines[i + 1]?.trim() && !CE.test(lines[i + 1])) { rest += ` ${lines[++i].trim()}`; used++; }
    const c = rest.indexOf(":");
    const title = (c < 0 ? rest : rest.slice(0, c)).trim();
    if (!title) problems.push(`${control.id} (${m[1]}) has no title.`);
    cur = push({ id: `${control.id} ${m[1]}`, parent: control.id, title, parts: [], type: "Requirement" });
    const text = c < 0 ? "" : rest.slice(c + 1).trim();
    if (text) cur.parts.push(text);
    blank = false; continue;
  }
  if (/^\s*Control Enhancements:?\s*$/.test(l)) { cur = control; blank = false; continue; }
  if (IRS.test(l)) { cur = control; add(cur, `(IRS-Defined): ${l.replace(IRS, "")}`, true); blank = false; continue; }
  add(cur, l, blank && !/^[a-z]/.test(l.trim()));
  blank = false;
}
const outRows = rows.map((r) => ({ id: r.id, parent: r.parent, title: r.title, text: r.parts.join("\n"), type: r.type }));
const controls = outRows.filter((r) => r.type === "Requirement" && !r.id.includes(" ")).length;
const ces = outRows.filter((r) => r.id.includes(" CE-")).length;
const families = outRows.filter((r) => r.type === "Domain").length;
// Every non-blank line is read; only the "Control Enhancements:" headings and page numbers are left out of the text.
if (used !== nonBlank) problems.push(`Used ${used} of ${nonBlank} lines.`);
if (families !== COUNTS.families || (COUNTS.controls && (controls !== COUNTS.controls || ces !== COUNTS.enhancements))) problems.push(`Expected ${COUNTS.families} families, ${COUNTS.controls} controls and ${COUNTS.enhancements} enhancements; got ${families}, ${controls} and ${ces}.`);
for (const r of outRows) if (!r.title) problems.push(`${r.id} has no title.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "irs-pub1075.csv"), csv(outRows));
console.log(`irs-pub1075.csv: ${families} families, ${controls} controls, ${ces} enhancements`);
