// Rebuilds the bundled NIST SP 800-172A profile in data/profiles from NIST's official PDF of the publication:
//   node scripts/convert-nist-sp800-172a.mjs <NIST.SP.800-172A.pdf> data/profiles
// The PDF is "NIST Special Publication 800-172A, Assessing Enhanced Security Requirements for Controlled Unclassified
// Information" (March 2022): https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-172A.pdf
// (DOI 10.6028/NIST.SP.800-172A). scripts/pdf-tagged.mjs reads its paragraphs and headings.
//
// The profile is Chapter 3's assessment procedures, one per SP 800-172 enhanced security requirement, under the same
// families and with the same IDs as the bundled SP 800-172 profile (3.1 Access Control, 3.1.1e …), so the two line up.
// Each requirement's text is the enhanced security requirement as 800-172A states it, then NIST's assessment
// objective (its determination statements, 3.1.1e[a] …), then the potential assessment methods and objects (Examine,
// Interview, Test). Assignments in the objectives keep NIST's markers (<3.2.1e_ODP[2]: frequency>), and an objective
// for an organization-defined parameter has NIST's ID (3.1.3e_ODP[1]). Stops if a requirement's statement differs from the bundled SP 800-172 profile's, if a family or
// requirement is missing from either, or if a procedure has no objective or methods.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import { pdfBlocks, joinLines } from "./pdf-tagged.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-nist-sp800-172a.mjs <NIST.SP.800-172A.pdf> <output folder>"); process.exit(1); }
const B = pdfBlocks(pdf);
const text = (b) => joinLines(b.lines);
if (!B.some((b) => /ASSESSING ENHANCED SECURITY REQUIREMENTS FOR CUI|Assessing Enhanced Security Requirements/i.test(text(b)))) { console.error("This doesn't look like NIST SP 800-172A."); process.exit(1); }
const problems = [];

// The bundled SP 800-172 profile, to check IDs, families and statements against.
const parseCsv = (t) => { const rows = []; let r = [], f = "", q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ",") { r.push(f); f = ""; } else if (c === "\n") { r.push(f.replace(/\r$/, "")); rows.push(r); r = []; f = ""; } else f += c; } return rows; };
const p172 = parseCsv(fs.readFileSync(new URL("../data/profiles/nist-sp800-172.csv", import.meta.url), "utf8")).slice(1).filter((r) => r[0]);
const fam172 = new Map(p172.filter((r) => r[4] === "Domain").map((r) => [r[0], r[2]]));
const req172 = new Map(p172.filter((r) => r[4] === "Requirement").map((r) => [r[0], r[3]]));

// Chapter 3: an H2 per family ("3.1 ACCESS CONTROL"), then per requirement: its ID, "ENHANCED SECURITY REQUIREMENT", the
// statement, "ASSESSMENT OBJECTIVE", "Determine if:", ID[x] and its statement pairs, "POTENTIAL ASSESSMENT METHODS AND
// OBJECTS", then ID + Examine/Interview/Test + its objects.
const start = B.findIndex((b) => b.tag === "H2" && /^3\.1 ACCESS CONTROL$/.test(text(b)));
const end = B.findIndex((b, i) => i > start && /^H[12]$/.test(b.tag) && /^(REFERENCES|APPENDIX)/.test(text(b)));
if (start < 0 || end < 0) problems.push("Couldn't find Chapter 3.");
const fams = [], reqs = [];
let cur = null, part = null;
const ID = /^3\.\d+\.\d+e$/, OBJ = /^(3\.\d+\.\d+e)(?:_ODP)?\[([a-z0-9]+)\]$/, METHOD = /^(Examine|Interview|Test)$/;
const famOf = (id) => fams.find((f) => f.id === id.replace(/\.\d+e$/, ""));
for (const b of B.slice(start, end)) {
  const t = text(b);
  if (b.size < 9) continue; // footnotes
  const h = b.tag === "H2" ? /^(3\.\d+) (.+)$/.exec(t) : null;
  // A family with no enhanced requirements is a heading and one sentence, which the PDF may draw in the middle of the
  // family before it; requirements go by their IDs' family, so it doesn't matter where.
  if (h) { fams.push({ id: h[1], heading: h[2], reqs: [] }); continue; }
  if (/^There are no enhanced security requirements for /.test(t)) continue;
  if (ID.test(t) && !(cur && part === "methods" && cur.id === t)) {
    const f = famOf(t); if (!f) { problems.push(`${t}: no family heading before it`); continue; }
    cur = { id: t, statement: [], objectives: [], methods: [] }; reqs.push(cur); f.reqs.push(cur); part = "id"; continue;
  }
  if (!cur) continue;
  if (t === "ENHANCED SECURITY REQUIREMENT") { part = "statement"; continue; }
  if (t === "ASSESSMENT OBJECTIVE") { part = "objective"; continue; }
  if (t === "POTENTIAL ASSESSMENT METHODS AND OBJECTS") { part = "methods"; continue; }
  if (part === "objective" && t === "Determine if:") continue;
  const o = OBJ.exec(t);
  if (part === "objective" && o) { if (o[1] !== cur.id) problems.push(`${cur.id}: objective ${t}`); cur.objectives.push({ id: t, text: "" }); continue; }
  if (part === "methods" && t === cur.id) continue; // the ID before each method, where the PDF repeats it
  if (part === "methods" && METHOD.test(t)) { cur.methods.push({ method: t, text: "" }); continue; }
  const add = (o, s) => { o.text = o.text ? (/\S-$/.test(o.text) ? o.text + s : `${o.text} ${s}`) : s; };
  if (part === "statement") cur.statement.push(t);
  else if (part === "objective" && cur.objectives.length) add(cur.objectives.at(-1), t);
  else if (part === "methods" && cur.methods.length) add(cur.methods.at(-1), t.replace(/^: */, ""));
  else problems.push(`${cur.id}: text outside a part: ${t.slice(0, 60)}`);
}

// ---- Check against SP 800-172, and write ----
const norm = (s) => s.replace(/\s+/g, " ").trim();
// 800-172A states two requirements with punctuation that differs from 800-172's ("scenarios, and"; "cryptographically-
// based and replay-resistant"). Their text is kept as 800-172A has it; any other difference stops the script.
const PUNCT = new Set(["3.2.2e", "3.5.1e"]);
const loose = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// Families with no enhanced requirements (3.3, 3.7, 3.8, 3.10) are left out, as in the SP 800-172 profile.
const used = fams.filter((f) => f.reqs.length);
for (const f of used) if (!fam172.has(f.id)) problems.push(`Family ${f.id} isn't in SP 800-172`);
for (const id of fam172.keys()) if (!used.some((f) => f.id === id)) problems.push(`Family ${id} is missing`);
for (const r of reqs) {
  const st = norm(r.statement.join(" "));
  if (!req172.has(r.id)) problems.push(`${r.id} isn't in SP 800-172`);
  else if (norm(req172.get(r.id)) !== st && !(PUNCT.has(r.id) && loose(req172.get(r.id)) === loose(st))) problems.push(`${r.id}: statement differs from SP 800-172:\n    172A: ${st}\n    172:  ${req172.get(r.id)}`);
  if (!r.objectives.length || r.objectives.some((o) => !o.text)) problems.push(`${r.id}: no objective`);
  if (!r.methods.length || r.methods.some((m) => !m.text)) problems.push(`${r.id}: no methods`);
}
for (const id of req172.keys()) if (!reqs.some((r) => r.id === id)) problems.push(`${id} is missing`);
if (new Set(reqs.map((r) => r.id)).size !== reqs.length) problems.push("A requirement appears twice.");
const rows = [];
for (const f of used) {
  rows.push([f.id, "", fam172.get(f.id) ?? f.heading, "", "Domain"]);
  for (const r of f.reqs) rows.push([r.id, f.id, "", [
    norm(r.statement.join(" ")), "", "Determine if:", ...r.objectives.map((o) => `${o.id} ${norm(o.text)}`), "",
    ...r.methods.map((m) => `${m.method}: ${norm(m.text)}`),
  ].join("\n"), "Requirement"]);
}
const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const file = `${out}/nist-sp800-172a.csv`;
fs.writeFileSync(file, ["ID,Parent,Title,Text,Type", ...rows.map((r) => r.map((c) => q(String(c))).join(","))].join("\r\n") + "\r\n");
console.log(`${file}: ${used.length} families, ${reqs.length} assessment procedures, ${reqs.reduce((n, r) => n + r.objectives.length, 0)} determination statements`);
if (problems.length) { console.log(`Check (${problems.length}):`); for (const p of problems.slice(0, 40)) console.log("  " + p); process.exitCode = 1; }
