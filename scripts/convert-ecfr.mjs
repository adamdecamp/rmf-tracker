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
// placed, no section holds content the converter would drop (tables and footnotes are kept as text), and the counts below.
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
  "cui-32cfr2002": {
    file: "cui-32cfr2002.csv",
    title: 32,
    query: "part=2002",
    citation: "32 CFR Part 2002",
    // 2002.4 (Definitions) is left out. The part's three subparts are headings.
    sections: ["2002.1", "2002.2", "2002.6", "2002.8", "2002.10", "2002.12", "2002.14", "2002.16", "2002.18", "2002.20", "2002.22", "2002.24", "2002.30", "2002.32", "2002.34", "2002.36", "2002.38", "2002.44", "2002.46", "2002.48", "2002.50", "2002.52", "2002.54", "2002.56"],
    subparts: true,
    counts: { rows: 324, requirements: 244 },
  },
  "nispom-32cfr117": {
    file: "nispom-32cfr117.csv",
    title: 32,
    query: "part=117",
    citation: "32 CFR Part 117",
    // 117.3 (Acronyms and Definitions) is left out.
    sections: ["117.1", "117.2", "117.4", "117.5", "117.6", "117.7", "117.8", "117.9", "117.10", "117.11", "117.12", "117.13", "117.14", "117.15", "117.16", "117.17", "117.18", "117.19", "117.20", "117.21", "117.22", "117.23", "117.24"],
    counts: { rows: 1474, requirements: 1101 },
  },
  "dfars-252.204-7012": {
    file: "dfars-252.204-7012.csv",
    title: 48,
    query: "section=252.204-7012",
    citation: "48 CFR 252.204-7012",
    // The section prescribes the clause and quotes it in full; the clause's paragraphs (a) to (m) are the profile.
    sections: ["252.204-7012"],
    counts: { rows: 41, requirements: 30 },
  },
  "glba-safeguards": {
    file: "glba-ftc-safeguards-16cfr314.csv",
    title: 16,
    query: "part=314",
    citation: "16 CFR Part 314",
    // The FTC's Safeguards Rule. 314.2 (Definitions) is left out.
    sections: ["314.1", "314.3", "314.4", "314.5", "314.6"],
    counts: { rows: 70, requirements: 52 },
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
    // With subparts, each is a heading ("Subpart B", "Key elements of the CUI Program") over its sections.
    let parent = "";
    if (cfg.subparts && sec.subpart) {
      parent = `Subpart ${sec.subpart.n}`;
      if (!rows.some((r) => r.id === parent)) rows.push({ id: parent, parent: "", title: sec.subpart.head.replace(/^Subpart [A-Z]+\s*[\u2014-]\s*/, ""), text: "", type: "Domain" });
    }
    rowsFor(sec, tree(sec, problems), parent, rows);
  }
  const reqs = rows.filter((r) => r.type === "Requirement").length;
  if (cfg.counts.rows && (rows.length !== cfg.counts.rows || reqs !== cfg.counts.requirements)) problems.push(`Expected ${cfg.counts.rows} rows and ${cfg.counts.requirements} requirements, got ${rows.length} and ${reqs}.`);
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  fs.writeFileSync(path.join(out, cfg.file), csv(rows));
  console.log(`${cfg.file}: ${rows.length} rows, ${reqs} requirements`);
};

if (import.meta.url === `file://${process.argv[1]}`) main();
