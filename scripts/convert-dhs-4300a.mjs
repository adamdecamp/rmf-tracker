// Rebuilds the bundled DHS 4300A profile in data/profiles from DHS's official PDF of the policy directive:
//   node scripts/convert-dhs-4300a.mjs <directive.pdf> data/profiles [--report]
// The PDF is "DHS Policy Directive 4300A, Information Technology System Security Program, Sensitive Systems",
// Version 13.3, February 13, 2023, published by DHS at
//   https://www.dhs.gov/sites/default/files/2023-05/V2.508%20Working%20file_DHS_4300A%20ITSSP%20SS%20Policy%20Directive%20FINAL%202023.02.13_kwb.pdf
// It needs nothing beyond Node: the text is read from the PDF's page content (Word output: Flate streams, WinAnsi
// text). Page headers and footers are marked as artifacts in the PDF and are left out.
//
// Output is RAMP's profile import sheet (ID, Parent, Title, Text, Type): each NIST SP 800-53 family the directive is
// written around is a heading (its introduction as the text), and each numbered policy statement under "… at a
// minimum, shall:" is a requirement, ID'd by family and number (AC.1, AC.2, …, never the 800-53 control IDs, which
// these are not). A statement's lettered and numbered sub-items stay in its text, one per line, as the directive
// writes them. Words the PDF hyphenates at a line end are joined again; --report lists each join so they can be checked.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import zlib from "node:zlib";

const [, , pdf, out] = process.argv;
const report = process.argv.includes("--report");
if (!pdf || !out) { console.error("Usage: node scripts/convert-dhs-4300a.mjs <directive.pdf> <output folder> [--report]"); process.exit(1); }

// ---- Text lines from the PDF's content streams, one per baseline, artifacts (headers, footers) left out ----
const WIN = { 0x82: "‚", 0x84: "„", 0x85: "…", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0xa0: " " };
// String escapes: a backslash before a line break continues the string, \ddd is octal, \n \r \t \b \f are controls,
// and before any other character the backslash is dropped.
const ESC = { n: "\n", r: "", t: "\t", b: "", f: "" };
const un = (x) => x.replace(/\\(\r?\n|[0-7]{1,3}|[\s\S])/g, (_, c) => (/^\r?\n$/.test(c) ? "" : /^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ESC[c] ?? c))
  .replace(/[\x80-\xff]/g, (ch) => WIN[ch.charCodeAt(0)] ?? ch);
function pdfLines(file) {
  const buf = fs.readFileSync(file), s = buf.toString("latin1"), lines = [];
  for (let i = 0; (i = s.indexOf("stream", i)) >= 0;) {
    let a = i + 6; if (s[a] === "\r") a++; if (s[a] === "\n") a++;
    const e = s.indexOf("endstream", a); if (e < 0) break;
    i = e + 9;
    let t; try { t = zlib.inflateSync(buf.subarray(a, e)).toString("latin1"); } catch { continue; }
    if (!/\bBT\b/.test(t)) continue;
    const tok = /\[((?:[^\]\\]|\\[\s\S])*)\]\s*TJ|\(((?:[^()\\]|\\[\s\S])*)\)\s*Tj|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]\b|T\*|\/Artifact\b[^\n]*BDC|\bEMC\b|\/[A-Za-z0-9]+\s*<<[^>]*>>\s*BDC|\/[A-Za-z0-9]+\s+BMC/g;
    let m, y = 0, lead = 12, size = 12, cur = "", curY = null;
    const marks = []; // marked-content stack: true for an artifact
    const put = (str) => {
      if (marks.includes(true)) return;
      if (curY !== null && Math.abs(y - curY) > 1.5) { lines.push(cur); cur = ""; }
      curY = y; cur += str;
    };
    while ((m = tok.exec(t))) {
      const w = m[0];
      if (w.startsWith("/Artifact")) { marks.push(true); continue; }
      if (/(BDC|BMC)$/.test(w)) { marks.push(false); continue; }
      if (w === "EMC") { marks.pop(); continue; }
      if (m[1] !== undefined) { let str = ""; for (const p of m[1].matchAll(/\(((?:[^()\\]|\\[\s\S])*)\)|(-?\d+\.?\d*)/g)) { if (p[1] !== undefined) str += un(p[1]); else if (Number(p[2]) < -250) str += " "; } put(str); }
      else if (m[2] !== undefined) put(un(m[2]));
      else if (m[3] !== undefined) { size = Math.abs(Number(m[6])) || size; y = Number(m[8]); }
      else if (m[9] !== undefined) { y += Number(m[10]) * size; if (w.endsWith("TD")) lead = -Number(m[10]) * size; }
      else if (w === "T*") y -= lead;
    }
    if (cur) lines.push(cur);
  }
  return lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

const all = pdfLines(pdf);
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, all.join("\n")); // the extracted lines, to check the reading
const title = all.slice(0, 12).join(" ");
if (!/4300A/.test(title) || !/Version 13\.3/.test(title)) { console.error("This doesn't look like DHS 4300A Version 13.3 (the edition this converter reads)."); process.exit(1); }

// ---- The policy section: from the "(AC) Access Control Family" heading (the contents line has dots and a page
// number after it) to Definitions ----
// A family heading reads "(AC) Access Control Family"; a line that only starts with an acronym in brackets, such as
// "(SP) must document …" where a sentence wraps, is not one.
const famAt = (l) => (/Control Family|Con-$/.test(l) ? /^\(([A-Z]{2})\) [A-Z]/.exec(l) : null);
const starts = all.map((l, i) => (/^\(AC\) Access Control Family$/.test(l) ? i : -1)).filter((i) => i >= 0);
const end = all.findIndex((l, i) => i > starts[0] && l === "Definitions");
if (starts.length !== 1 || end < 0) { console.error("Couldn't find the policy section (the families, then Definitions)."); process.exit(1); }
const body = all.slice(starts[0], end);

// Join a family heading that wraps ("… Con-" / "trol Family").
for (let i = 0; i < body.length - 1; i++) if (famAt(body[i]) && !/Family/.test(body[i]) && /Family/.test(body[i + 1])) { body[i] = body[i].replace(/-$/, "") + body[i + 1]; body.splice(i + 1, 1); }

// ---- Line-end hyphens: Word hyphenates automatically. "re-" + "quirements" is joined as "requirements", unless the
// hyphenated form also appears unbroken elsewhere in the directive (public-facing, phishing-resistant). ----
const text = all.join("\n");
const joins = [];
const COMPOUNDS = new Set(["public-facing", "side-channel"]);
function unwrap(lines) {
  let s = "";
  for (const l of lines) {
    if (!s) { s = l; continue; }
    const m = /([A-Za-z]+)-$/.exec(s), n = /^([A-Za-z]+)/.exec(l);
    if (m && n && /^[a-z]/.test(n[1])) {
      // Kept as well: after an acronym (DHS-defined, NIST-standard), and two compounds the directive only ever breaks
      // at the hyphen. --report lists every join for checking.
      const keep = /^[A-Z]{2,}$/.test(m[1]) || COMPOUNDS.has(`${m[1]}-${n[1]}`.toLowerCase())
        || new RegExp(`\\b${m[1]}-${n[1]}\\b`).test(text.replace(new RegExp(`${m[1]}-\\n${n[1]}`, "g"), ""));
      joins.push(`${m[1]}-${n[1]} -> ${keep ? `${m[1]}-${n[1]}` : m[1] + n[1]}`);
      s = keep ? s + l : s.slice(0, -1) + l;
    } else s += " " + l;
  }
  return s;
}
// A statement's text: sub-items ("a)", "i)", "(1)", "(a)", "•") each start a line; wrapped lines are joined.
const SUB = /^(\(?[a-z]{1,4}\)|\(\d+\)|\d+[.)]|[a-z]\.|[ivx]+\.|•)\s/;
function paragraphs(lines) {
  const parts = []; let cur = [];
  for (const l of lines) { if (SUB.test(l) && cur.length) { parts.push(cur); cur = []; } cur.push(l); }
  if (cur.length) parts.push(cur);
  return parts.map(unwrap).join("\n");
}

// ---- Families and their numbered statements ----
// The directive's numbering is not always regular, so statements are ID'd in order within each family (AC.1, AC.2,
// …) and a statement DHS printed with another number says so in its title ("Numbered 2) in the directive"):
// - A list that restarts at 1 and then gives way to the outer list again (CP 8: 1. 2. 3., then 9.) is part of the
//   statement before it, kept in its text.
// - A list that restarts and never gives way (CA: 1. to 4., then 2) to 17)) carries on as statements.
// - A short line with no closing punctuation, after a finished sentence and before a "1." (AT 1: Cybersecurity
//   Awareness and Training Program, Privacy) is a section of the family, with its own heading.
// - A family with no "… shall:" list (SR, which DHS marks as a placeholder) takes its statements from its numbered
//   items; the text before the first one is the family's introduction.
const NUM = /^(\d+)[.)]\s(.*)$/;
const isSection = (lines, k) => {
  const l = lines[k], prev = k ? lines[k - 1] : ".", nx = lines[k + 1] ?? "";
  return l.length <= 90 && /^[A-Z]/.test(l) && !/[.,;:)]$/.test(l) && !NUM.test(l) && /[.:]$/.test(prev) && /^1[.)]\s/.test(nx);
};
// The directive is written around the NIST SP 800-53 Rev. 5 control families; the headings use their names.
const FAMILIES = {
  AC: "Access Control", AT: "Awareness and Training", AU: "Audit and Accountability", CA: "Assessment, Authorization, and Monitoring",
  CM: "Configuration Management", CP: "Contingency Planning", IA: "Identification and Authentication", IR: "Incident Response",
  MA: "Maintenance", MP: "Media Protection", PE: "Physical and Environmental Protection", PL: "Planning", PM: "Program Management",
  PS: "Personnel Security", PT: "PII Processing and Transparency", RA: "Risk Assessment", SA: "System and Services Acquisition",
  SC: "System and Communications Protection", SI: "System and Information Integrity", SR: "Supply Chain Risk Management",
};
const NAMES = {};
const rows = [], problems = [];
for (let i = 0; i < body.length;) {
  const f = famAt(body[i]);
  if (!f) { problems.push(`Line outside a family: ${body[i]}`); i++; continue; }
  const fam = f[1], placeholder = /Placeholder/.test(body[i]);
  const name = FAMILIES[fam];
  if (!name) { problems.push(`Unknown family ${fam}: ${body[i]}`); }
  NAMES[fam] = name;
  let stop = i + 1; while (stop < body.length && !famAt(body[stop])) stop++;
  const lines = body.slice(i + 1, stop);
  i = stop;
  const shall = lines.findIndex((l) => /shall:$/.test(l));
  const first = shall >= 0 ? shall + 1 : lines.findIndex((l) => NUM.test(l));
  if (first < 0) { problems.push(`${fam}: no statements`); continue; }
  rows.push({ id: fam, parent: "", title: placeholder ? `${name} (DHS: placeholder for policy in development)` : name, text: unwrap(lines.slice(0, shall >= 0 ? shall : first)), type: "Domain" });
  const items = lines.slice(first);
  let seq = 0, n = 0, sec = 0, parent = fam, cur = null, nestedUntil = -1;
  const flush = () => { if (cur) rows.push(cur); cur = null; };
  for (let k = 0; k < items.length; k++) {
    const l = items[k];
    if (isSection(items, k)) {
      flush(); sec++; n = 0;
      parent = `${fam}:${sec}`;
      rows.push({ id: parent, parent: fam, title: l.replace(/^[A-Z]{2} \d+:\s*/, ""), text: "", type: "Domain" });
      continue;
    }
    const m = NUM.exec(l);
    if (m && k > nestedUntil) {
      const num = Number(m[1]);
      if (num !== n + 1 && num <= n && cur) {
        // A restart: nested if the outer list resumes (n + 1) before the next section or the family's end, with a
        // number the restarted list itself wouldn't come to next (CP: 1. 2. 3., then 9.).
        let r = k + 1, inner = num;
        for (; r < items.length && !isSection(items, r); r++) {
          const mm = NUM.exec(items[r]); if (!mm) continue;
          const v = Number(mm[1]);
          if (v === inner + 1) { inner = v; continue; }
          if (v === n + 1) break;
        }
        if (r < items.length && !isSection(items, r)) { nestedUntil = r - 1; cur.lines.push(l); continue; }
      }
      flush(); seq++;
      const printed = `${m[1]}${l[m[1].length]}`;
      cur = { id: `${fam}.${seq}`, parent, title: num === (sec ? n + 1 : seq) ? "" : `Numbered ${printed} in the directive`, lines: [l], type: "Requirement" };
      if (num !== n + 1) problems.push(`${fam}.${seq}: printed ${printed} after ${n}`);
      n = num;
      continue;
    }
    if (!cur) { problems.push(`${fam}: text before the first statement: ${l}`); continue; }
    cur.lines.push(l);
  }
  flush();
}
for (const r of rows) if (r.lines) { r.text = paragraphs(r.lines); delete r.lines; }

const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const file = `${out}/dhs-4300a-13.3.csv`;
fs.writeFileSync(file, ["ID,Parent,Title,Text,Type", ...rows.map((r) => [r.id, r.parent, r.title, r.text, r.type].map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n");
const reqs = rows.filter((r) => r.type === "Requirement");
console.log(`${file}: ${rows.filter((r) => r.type === "Domain" && !r.parent).length} families, ${reqs.length} policy statements`);
for (const [fam, name] of Object.entries(NAMES)) console.log(`  ${fam} ${name}: ${reqs.filter((r) => r.id.startsWith(`${fam}.`)).length}`);
if (problems.length) { console.log("Check:"); for (const p of problems) console.log("  " + p); }
if (report) { console.log("Line-end hyphens:"); for (const j of [...new Set(joins)].sort()) console.log("  " + j); }
