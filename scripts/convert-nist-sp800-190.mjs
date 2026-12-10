// Rebuilds the bundled NIST SP 800-190 profile in data/profiles from NIST's official PDF of the publication:
//   node scripts/convert-nist-sp800-190.mjs <NIST.SP.800-190.pdf> data/profiles
// The PDF is "NIST Special Publication 800-190, Application Container Security Guide" (September 2017):
//   https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-190.pdf (DOI 10.6028/NIST.SP.800-190)
// It is a tagged PDF; scripts/pdf-tagged.mjs reads its paragraphs, list items and headings.
//
// SP 800-190 is guidance. The profile holds what it recommends:
// - ES: the six recommendations of its Executive Summary, each titled with NIST's recommendation (in bold there) and
//   with NIST's explanation as its text;
// - 4: Section 4, Countermeasures for Major Risks: its subsections (4.1 Image … 4.5 Host OS) as headings and each
//   countermeasure (4.1.1 Image vulnerabilities …) as a requirement, titled with the risk it counters, as NIST
//   titles it; 4.6 Hardware Countermeasures, which has no subsections, is one requirement.
// Text is NIST's, paragraphs and list items one per line (bulleted items marked "• ", numbered ones as NIST numbers
// them). Footnotes, figure captions and footnote marks are left out; bracketed citations ([18]) are kept.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import { pdfBlocks, joinLines } from "./pdf-tagged.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-nist-sp800-190.mjs <NIST.SP.800-190.pdf> <output folder>"); process.exit(1); }
const B = pdfBlocks(pdf).map((b) => ({ ...b, text: joinLines(b.lines) }));
if (!B.some((b) => /Application Container Security Guide/.test(b.text))) { console.error("This doesn't look like NIST SP 800-190."); process.exit(1); }
const problems = [];

// Body text of a run of blocks: footnotes and captions (below the body size) and footnote marks left out; a block
// that continues the one before (a citation, a link, a span, or text starting in lower case or with punctuation,
// as after a footnote mark) is joined to it.
const BODY = 11;
function body(blocks) {
  const paras = [];
  for (const b of blocks) {
    if (b.size < BODY || /^\d+$/.test(b.text)) continue;
    const cont = ["Span", "Reference", "Link"].includes(b.tag) || /^[a-z;,.:)\]]/.test(b.text);
    if (cont && paras.length) { paras[paras.length - 1] += /^[;,.:)\]]/.test(b.text) ? b.text : ` ${b.text}`; continue; }
    // A list item: Word draws its bullet as a symbol-font glyph (read as "•"), or not at all; numbered items keep NIST's numbers.
    paras.push(b.tag === "LBody" && !/^\d+\.\s/.test(b.text) ? `• ${b.text.replace(/^[•\uf0b7]\s*/, "")}` : b.text);
  }
  return paras.join("\n");
}

const rows = [];
// ---- Executive Summary recommendations: NIST's bold lead sentences, each followed by its explanation ----
const ES = [
  "Tailor the organization’s operational culture and technical processes to support the new way of developing, running, and supporting applications made possible by containers.",
  "Use container-specific host OSs instead of general-purpose ones to reduce attack surfaces.",
  "Only group containers with the same purpose, sensitivity, and threat posture on a single host OS kernel to allow for additional defense in depth.",
  "Adopt container-specific vulnerability management tools and processes for images to prevent compromises.",
  "Consider using hardware-based countermeasures to provide a basis for trusted computing.",
  "Use container-aware runtime defense tools.",
];
const esStart = B.findIndex((b) => b.tag === "H1" && b.text === "Executive Summary");
const esEnd = B.findIndex((b, i) => i > esStart && (b.tag === "TOCI" || b.tag === "H1"));
const es = B.slice(esStart + 1, esEnd);
const at = ES.map((t) => es.findIndex((b) => b.text === t));
at.forEach((k, n) => { if (k < 0) problems.push(`Executive Summary recommendation not found: ${ES[n]}`); });
rows.push(["ES", "", "Executive Summary recommendations", body(es.slice(0, at[0]).filter((b) => b.tag === "P").slice(-1)), "Domain"]);
ES.forEach((t, n) => rows.push([`ES.${n + 1}`, "ES", t, body(es.slice(at[n] + 1, n + 1 < ES.length ? at[n + 1] : es.length)), "Requirement"]));

// ---- Section 4: Countermeasures for Major Risks ----
const s4 = B.findIndex((b) => b.tag === "H1" && b.text === "4 Countermeasures for Major Risks");
const s5 = B.findIndex((b, i) => i > s4 && b.tag === "H1");
if (s4 < 0 || s5 < 0) problems.push("Couldn't find Section 4 and the section after it.");
const sec = B.slice(s4 + 1, s5);
const heads = sec.map((b, i) => ({ i, b, m: /^(4\.\d(?:\.\d)?) (.+)$/.exec(b.text) })).filter((h) => /^H[23]$/.test(h.b.tag) && h.m);
const firstH = heads[0]?.i ?? sec.length;
rows.push(["4", "", "Countermeasures for Major Risks", body(sec.slice(0, firstH)), "Domain"]);
heads.forEach((h, n) => {
  const [, id, title] = h.m, next = heads[n + 1]?.i ?? sec.length, text = body(sec.slice(h.i + 1, next));
  const hasSubs = heads.some((x) => x.m[1].startsWith(`${id}.`));
  if (id.split(".").length === 2 && hasSubs) { rows.push([id, "4", title, text, "Domain"]); if (text) problems.push(`${id}: text before its first subsection`); }
  else rows.push([id, id.split(".").length === 3 ? id.replace(/\.\d$/, "") : "4", title, text, "Requirement"]);
  if (!text && !hasSubs) problems.push(`${id}: no text`);
});

const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync(out, { recursive: true });
const file = `${out}/nist-sp800-190.csv`;
fs.writeFileSync(file, ["ID,Parent,Title,Text,Type", ...rows.map((r) => r.map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n");
const reqs = rows.filter((r) => r[4] === "Requirement");
console.log(`${file}: ${reqs.filter((r) => r[1] === "ES").length} Executive Summary recommendations, ${reqs.length - ES.length} countermeasures`);
if (problems.length) { console.log("Check:"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
