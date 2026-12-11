// Rebuilds a bundled regulation profile in data/profiles from the eCFR's XML of the regulation:
//   node scripts/convert-ecfr.mjs <family> <file.xml> data/profiles
// Get the XML from the eCFR versioner API (it needs a compressed response, hence --compressed):
//   curl --compressed -o <file.xml> "https://www.ecfr.gov/api/versioner/v1/full/<date>/title-<n>.xml?<query>"
// with the <n> and <query> listed for the family below, and <date> the eCFR's "up to date as of" date
// (https://www.ecfr.gov/api/versioner/v1/titles). The eCFR is the Office of the Federal Register's
// continuously updated, editorially compiled CFR; it is not the official legal edition (that is the annual CFR on
// govinfo.gov), which the manifest's caveat says.
//
// The profile is the regulation's sections, numbered as the CFR numbers them: each section (164.308) is a heading,
// each paragraph with sub-paragraphs (164.308(a)(1)) is a heading too, and each paragraph without any
// (164.308(a)(1)(ii)(A)) is a requirement. A section with no numbered paragraphs is a requirement itself. A leading
// italic heading ("Standard: Security management process.") is the title; the text is the eCFR's, tags removed.
// Paragraph numbering is read by scripts/ecfr-text.mjs, which also checks that every letter and digit of every
// paragraph lands in the profile. Checks here: the XML is the expected part, each listed section is present and
// placed, no section holds a table or other content the converter would drop, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { sections, tree, rowsFor, csv } from "./ecfr-text.mjs";

export const FAMILIES = {
  "hipaa-security-rule": {
    file: "hipaa-security-rule.csv",
    title: 45,
    query: "part=164&subpart=C",
    citation: "45 CFR Part 164 Subpart C",
    // 164.304 (Definitions) and 164.318 (compliance dates of 2005 and 2006) are left out, as is Appendix A (a
    // summary matrix of the standards in 164.308 to 164.312).
    sections: ["164.302", "164.306", "164.308", "164.310", "164.312", "164.314", "164.316"],
    counts: { rows: 131, requirements: 89 },
  },
};

const main = () => {
  const [, , family, file, out] = process.argv;
  const cfg = FAMILIES[family];
  if (!cfg || !file || !out) { console.error(`Usage: node scripts/convert-ecfr.mjs <${Object.keys(FAMILIES).join("|")}> <file.xml> <output folder>`); process.exit(1); }
  const xml = fs.readFileSync(file, "utf8");
  const problems = [];
  if (!xml.includes(`&quot;citation&quot;:&quot;${cfg.citation}&quot;`) && !xml.includes(`&amp;quot;citation&amp;quot;:&amp;quot;${cfg.citation}&amp;quot;`)) problems.push(`This doesn't look like ${cfg.citation}.`);
  const all = sections(xml), rows = [];
  for (const n of cfg.sections) {
    const sec = all.find((s) => s.n === n);
    if (!sec) { problems.push(`Section ${n} is missing.`); continue; }
    if (sec.other.length) problems.push(`Section ${n} holds ${sec.other.join(", ")}, which the converter would leave out.`);
    rowsFor(sec, tree(sec, problems), cfg.group ? cfg.group(sec) : "", rows);
  }
  const reqs = rows.filter((r) => r.type === "Requirement").length;
  if (cfg.counts.rows && (rows.length !== cfg.counts.rows || reqs !== cfg.counts.requirements)) problems.push(`Expected ${cfg.counts.rows} rows and ${cfg.counts.requirements} requirements, got ${rows.length} and ${reqs}.`);
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  fs.writeFileSync(path.join(out, cfg.file), csv(rows));
  console.log(`${cfg.file}: ${rows.length} rows, ${reqs} requirements`);
};

if (import.meta.url === `file://${process.argv[1]}`) main();
