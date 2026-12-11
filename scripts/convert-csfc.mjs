// Rebuilds a bundled NSA CSfC capability package or annex profile in data/profiles from NSA's PDF:
//   node scripts/convert-csfc.mjs <document> <PDF> data/profiles
// where <document> is one of the keys of DOCS below. nsa.gov refuses downloads from the cloud environment this was
// built in, so the user supplied the PDFs (named in each entry's source), published on nsa.gov under Commercial
// Solutions for Classified Program > Capability Packages / Annexes.
// The profile has the document's requirement tables: one heading per requirement digraph (the ID up to its number,
// titled as the document's own list of digraphs, or as its table where it has none), over its requirements, IDs as
// printed (DAR-PS-1). Each
// requirement's text is its Requirement Description, then its other columns, each on a line of its own under the
// column's heading; empty cells are left out. A bulleted list in a cell keeps one line per bullet. The prose between
// tables, the algorithm and other tables without requirement IDs, and the appendices are left out.
// The table columns are read from the words' positions (scripts/pdf-words.mjs: pdftotext -bbox).
// Footnotes are left out, and so are their marks (raised numbers), which must be the ones listed per document.
// Checks: the first page names the edition, every digraph's numbers run without a gap (or as listed in skips: numbers
// the document itself leaves out; where a document prints them out of order, order: "number" lists them by number), the digraphs are the listed ones, and the counts.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";
import { pdfWords, tableRows } from "./pdf-words.mjs";

const DOCS = {
  "dar-cp": {
    file: "nsa-csfc-dar-cp-5-1.csv",
    edition: /Data-at-Rest \(DAR\)\s+Capability Package 5\.1\.0\s+Version 5\.1\.0\s+25 March 2026/,
    id: /^DAR-([A-Z0-9]+)-(\d+)$/,
    columns: [["Req #", /^Req #$/], ["Requirement Description", /^Requirement Description$/], ["Solution Designs", /^Solution Designs$/],
      ["Use Case", /^Use Case$/], ["Threshold/Objective", /^Threshold ?\/ ?Objective$/], ["Alternative", /^Alternative$/]],
    // Table 5, Requirement Digraphs.
    digraphs: { PS: "Product Selection Requirements", SR: "Overall Solution Requirements", CR: "Configuration Requirements for All DAR Components",
      SW: "SWFDE Component Requirements", FE: "FE Component Requirements", PE: "PE Component Requirements", HW: "HWFDE Component Requirements",
      EU: "EUD Requirements", CM: "Configuration Change Detection Requirements", DM: "Device Management Requirements", AU: "Auditing Requirements",
      KM: "Key Management Requirements for All DAR Components", SC: "Supply Chain Risk Management Requirements",
      GD: "Use and Handling of Solution Requirements", RP: "Incident Reporting Requirements", TR: "Testing Requirements" },
    digraphTable: /Table 5: Requirement Digraphs/,
    counts: { rows: 181, requirements: 165 },
  },
  "km-annex": {
    file: "nsa-csfc-km-annex-3-0.csv",
    edition: /Key Management Requirements\s+Annex 3\.0\.0\s+Version 3\.0\.0\s+27 March 2026/,
    // KM-1 (Table 3) has no digraph; Tables 9 to 12 hold the packages' own key management requirements (MA-KM-1).
    id: /^((?:KM|MA|WLAN|MSC|EG)(?:-[A-Z]+)?)-(\d+)$/,
    columns: [["Req #", /^Req #$/], ["Requirement Description", /^Requirement Description$/], ["Threshold/Objective", /^Threshold ?\/ ?Objective$/],
      ["Alternative", /^Alternative$/], ["CA Type", /^CA Type$/]],
    // As the tables' captions (the annex has no list of digraphs).
    digraphs: { "KM-PS": "Product Selection Requirements", KM: "PKI General Requirements", "KM-CI": "Certificate Issuance Requirements",
      "KM-RK": "Certificate Rekey Requirements", "KM-CR": "Certificate Revocation and CDP Requirements", "MA-KM": "Wireless Password Requirements",
      "WLAN-KM": "Campus WLAN CP Key Management Requirements", "MSC-KM": "MACsec Key Management Requirement",
      "EG-KM": "Enterprise Gray Annex Key Management Requirements", "KM-RB": "Role-Based Personnel Requirements", "KM-TR": "Test Requirement" },
    // Footnote mark in the tables: long-life² (KM-25).
    marks: ["2"],
    counts: { rows: 128, requirements: 117 },
  },
  "skm-annex": {
    file: "nsa-csfc-skm-annex-3-0.csv",
    edition: /Symmetric Key Management Requirements\s+Annex 3\.0\.0\s+Version 3\.0\.0\s+27 March 2026/,
    id: /^(PSK-[A-Z]+)-(\d+)$/,
    columns: [["Req #", /^Req\.? #$/], ["General Requirement", /^General Requirement$/],
      ["Additional Implementation Requirements", /^Additional Implementation Requirements$/], ["Threshold/Objective", /^Threshold ?\/ ?Objective$/]],
    // As the tables' captions (the annex has no list of digraphs).
    digraphs: { "PSK-GD": "PSK Generation, Distribution and Installation Requirements for CSfC Solutions", "PSK-U": "PSK Usage Requirements for CSfC Solutions",
      "PSK-RK": "PSK Rekey Requirements for CSfC Solutions", "PSK-CR": "PSK Compromise Recovery Requirements for CSfC Solutions",
      "PSK-KC": "KGS Connectivity Requirements for CSfC Solutions", "PSK-KA": "Additional KGS Audit Requirements for CSfC Solutions",
      "PSK-TR": "PSK Testing Requirements for CSfC Solutions", "PSK-RB": "Role-Based Personnel Requirements" },
    // Footnote marks in the tables: NSA-approved⁷, FIPS 140-2/3 validated⁸, NSA approved⁹ (PSK-GD-1), (TPI)¹⁰.
    marks: ["7", "8", "9", "10"],
    counts: { rows: 59, requirements: 51 },
  },
  "cm-annex": {
    file: "nsa-csfc-cm-annex-2-0.csv",
    edition: /Continuous Monitoring\s+Annex 2\.0\.0\s+Version 2\.0\.0\s+22 September 2026/,
    id: /^CM-([A-Z0-9]+)-(\d+)$/,
    columns: [["Req #", /^Req #$/], ["Requirement Description", /^Requirement Description$/], ["Capability Package", /^Capability Packa ?ge$/],
      ["Threshold/Objective", /^Threshold ?\/ ?Objective$/], ["Alternative", /^Alternative$/]],
    // Table 3, Requirement Digraphs.
    digraphs: { MP: "Monitoring Point Requirements", MP1: "Monitoring Point 1 Requirements", MP2: "Monitoring Point 2 Requirements",
      MP3: "Monitoring Point 3 Requirements", MP4: "Monitoring Point 4 Requirements", MP5: "Monitoring Point 5 Requirements",
      MP6: "Monitoring Point 6 Requirements", MP7: "Monitoring Point 7 Requirements", MP8: "Monitoring Point 8 Requirements",
      VMP8: "Virtual Monitoring Point 8 Requirements", DO: "Dedicated Outer Requirements", MDM: "Mobile Device Management Requirements",
      LN: "Logging Requirements", GR: "General Requirements", SM: "SIEM/SOAR Requirements", MI: "Multi-Inner Enclave Requirements",
      MS: "Multi-Site Requirements", CD: "Consolidated Monitoring Requirements" },
    digraphTable: /Table 3\. Requirement Digraphs/,
    // Appendix A's Table 23 (Tactical Implementation Continuous Monitoring Overlay) restates requirements with other values.
    until: /^Table 23\. Tactical Implementation/,
    counts: { rows: 271, requirements: 253 },
  },
  "wids-annex": {
    file: "nsa-csfc-wids-annex-2-0.csv",
    edition: /Wireless Intrusion Detection System\/Wireless\s+Intrusion Prevention System \(WIDS\/WIPS\)\s+Annex 2\.0\.0\s+Version 2\.0\.0\s+5 March 2024/,
    id: /^WIDS-([A-Z]+)-(\d+)$/,
    columns: [["Req #", /^Req #$/], ["Requirement Description", /^Requirement Description$/], ["Threshold/Objective", /^Threshold ?\/ ?Objective$/],
      ["Alternative", /^Alternative$/]],
    // Table 4, Requirement Digraphs, except CL: Table 4 lists the cellular requirements as GP, but Table 8 and its IDs use
    // CL, so CL is titled as Table 8.
    digraphs: { GR: "WIDS General Requirements", WL: "WIDS WLAN Detection Requirements", ED: "WIDS Extended Detection Requirements",
      CL: "WIDS Cellular (CL) Requirements", BT: "WIDS Bluetooth Detection Requirements", WIP: "WIPS WLAN Requirements",
      AU: "Auditing Requirements", CM: "Continuous Monitoring Requirements", TR: "Testing Requirements" },
    digraphTable: /Table 4\. Requirement Digraphs/,
    // Table 7 prints two of its (withdrawn) rows as WIDS-EU-7 and WIDS-EU-8, between WIDS-ED-6 and WIDS-ED-9: kept as
    // printed, under ED.
    under: { "WIDS-EU-7": "ED", "WIDS-EU-8": "ED" },
    counts: { rows: 120, requirements: 111 },
  },
  "eg-annex": {
    file: "nsa-csfc-eg-annex-1-2.csv",
    edition: /Enterprise Gray \(EG\) Implementation\s+Requirements Annex 1\.2\.0\s+Version 1\.2\.0\s+27 March 2026/,
    id: /^EG-([A-Z]+)-(\d+)$/,
    columns: [["Req #", /^Req #$/], ["Requirement Description", /^Requirement Description$/], ["Threshold/Objective", /^Threshold ?\/ ?Objective$/],
      ["Alternative", /^Alternative$/], ["Capability Package", /^Capability Packa ?ge$/]],
    // Table 3, Requirements Digraph.
    digraphs: { FW: "General Enterprise Gray Requirements", DR: "Scalability Requirements", AR: "Site Survivability Requirements",
      PS: "Product Selection Requirements", TR: "Testing Requirements" },
    digraphTable: /Table 3\. Requirements Digraph/,
    // The digraphs' requirements are spread over Tables 8 to 12, so they're listed by number.
    order: "number",
    // Table 8 and Table 11 both print an EG-AR-25 and an EG-AR-26, with different requirements. Adam's choice (Dec 2026):
    // one ID each, holding both requirements, labeled with their tables.
    duplicates: ["EG-AR-25", "EG-AR-26"],
    notMarks: ["cnsa2"],
    counts: { rows: 78, requirements: 73 },
  },
  "msc-cp": {
    file: "nsa-csfc-msc-cp-1-3.csv",
    edition: /Multi-Site Connectivity \(MSC\)\s+Capability Package 1\.3\.0\s+Version 1\.3\.0\s+27 March 2026/,
    id: /^MSC-([A-Z]+)-(\d+)$/,
    columns: [["Req #", /^Req\.? #$/], ["Requirement Description", /^Requirement Description$/], ["Threshold/Objective", /^Threshold ?\/ ?Objective$/],
      ["Alternative", /^Alternative$/]],
    // Table 3, Requirement Digraphs (the digraphs it sends to the annexes, CM, MR, AU and KM, have no requirements here).
    digraphs: { PS: "Product Selection Requirements", SR: "Overall Solution Requirements", VG: "VPN Gateway Requirements",
      MD: "MACsec Device Requirements", AA: "Certificate-based MACsec Authentication and Authorization Requirements",
      IR: "Additional Requirements for Inner Encryption Components", OR: "Additional Requirements for Outer Encryption Components",
      PF: "Port Filtering Requirements for Solution Components", DM: "Device Management Requirements",
      GD: "Use and Handling of Solutions Requirements", RP: "Incident Reporting Requirements", RB: "Role-Based Personnel Requirements",
      TR: "Testing Requirement" },
    digraphTable: /Table 3\. Requirement Digraphs/,
    // Footnote mark in the tables: transit¹ (MSC-SR-14). "cnsa2" is part of an IETF draft's name (MSC-VG-20).
    marks: ["1"],
    notMarks: ["cnsa2"],
    counts: { rows: 227, requirements: 214 },
  },
};

// What the coded columns hold, to catch a word read into the wrong column.
const CODES = String.raw`(?:[A-Z][A-Z0-9]{0,3}|All|ALL)(?:(?:,? |,|\/)(?:[A-Z][A-Z0-9]{0,3}|All|ALL))*,?`;
const CELL = {
  "Threshold/Objective": /^(?:T ?= ?O|T|O|-)$/, // "-" for a relocated requirement (EG-AR-12)
  "Solution Designs": new RegExp(`^${CODES}$`),
  "Use Case": new RegExp(`^${CODES}$`),
  "Capability Package": new RegExp(`^${CODES}$`),
  Alternative: /^(?:-|Optional|Objective|[A-Z]+(?:-[A-Z0-9]+)+(?:,? (?:or |and )?[A-Z]+(?:-[A-Z0-9]+)+)*)$/,
};

const [, , key, pdf, out] = process.argv;
const doc = DOCS[key];
if (!doc || !pdf || !out) { console.error(`Usage: node scripts/convert-csfc.mjs <${Object.keys(DOCS).join("|")}> <PDF> <output folder>`); process.exit(1); }
const problems = [];
const front = execFileSync("pdftotext", ["-l", "1", "-layout", pdf, "-"]).toString("utf8").replace(/[ \t]+/g, " ");
if (!doc.edition.test(front)) problems.push("The first page doesn't name the expected edition.");

const pages = pdfWords(pdf);
const id = doc.id;
const rows = tableRows(pages, { id, columns: doc.columns.map(([n, re]) => [n, new RegExp(re.source.replace(/ \??/g, ""))]), until: doc.until });

// The headings' titles must be the document's: each title's words appear, in order, in the digraph table's lines
// (where the document has one), or the title is a table's caption.
const all = pages.flatMap((p) => p.lines.map((l) => l.words.map((w) => w.t).join(" ")));
const at = doc.digraphTable ? all.findIndex((l) => doc.digraphTable.test(l) && !/\.{5}/.test(l)) : -1;
const region = at < 0 ? [] : all.slice(at, at + 60).join(" ").split(/\s+/);
for (const [dg, title] of Object.entries(doc.digraphs)) {
  let k = region.indexOf(dg);
  const ok = (k >= 0 && title.split(" ").every((w) => (k = region.indexOf(w, k + 1)) >= 0)) || all.some((l) => new RegExp(String.raw`^Table \d+[.:] `).test(l) && l.replace(/^Table \d+[.:] /, "") === title);
  if (!ok) problems.push(`Heading ${dg}'s title "${title}" isn't in the digraph table or a table caption.`);
}

/** A cell's lines as text: wrapped lines joined (a line ending in a hyphen joins without a space), a bullet per line. */
function cellText(lines) {
  const out = [];
  let bullet = null;
  for (const { x, t } of lines) {
    if (/^[•◦▪]/.test(t)) { out.push(t); bullet = x; continue; }
    if (!out.length || (bullet !== null && x < bullet + 2)) { out.push(t); bullet = null; continue; }
    out[out.length - 1] = /\S-$/.test(out.at(-1)) ? out.at(-1) + t : `${out.at(-1)} ${t}`;
  }
  return out.join("\n");
}

const out_ = [], last = new Map(), skips = doc.skips ?? {};
for (const r of rows) {
  const [, printed, n] = id.exec(r.id);
  const dg = doc.under?.[r.id] ?? printed;
  if (!doc.digraphs[dg]) { problems.push(`${r.id} (page ${r.page}): digraph ${dg} isn't listed.`); continue; }
  if (doc.order !== "number") {
    let want = (last.get(dg) ?? 0) + 1;
    while ((skips[dg] ?? []).includes(want)) want++;
    if (Number(n) !== want) problems.push(`${r.id} (page ${r.page}): expected number ${want} of ${dg}.`);
  }
  last.set(dg, Number(n));
  const desc = cellText(r.cells[doc.columns[1][0]] ?? []);
  if (!desc) problems.push(`${r.id}: no description.`);
  const extra = doc.columns.slice(2).map(([label]) => [label, cellText(r.cells[label] ?? [])]).map(([l, v]) => [l, CELL[l] ? v.replace(/\n/g, " ") : v]).filter(([, v]) => v);
  // A number set right after a word may be a footnote mark the PDF doesn't raise.
  for (const t of [desc, ...extra.map(([, v]) => v)]) for (const m of t.matchAll(/\b[A-Za-z]*[a-z]{2}\d{1,2}\b/g)) if (!(doc.notMarks ?? []).includes(m[0])) problems.push(`${r.id}: "${m[0]}" looks like a footnote mark.`);
  for (const [label, v] of extra) if (CELL[label] && !CELL[label].test(v)) problems.push(`${r.id} (page ${r.page}): ${label} "${v}" isn't what that column holds.`);
  if (!extra.some(([l]) => /^Threshold/.test(l)) && !/^\(?(Withdrawn|Moved to|Requirement replaced by|Requirement has been relocated)/.test(desc)) problems.push(`${r.id} (page ${r.page}): no Threshold/Objective (${desc.slice(0, 60)}).`);
  const text = [desc, ...extra.map(([l, v]) => `${l}: ${v}`)].join("\n");
  // An ID the document prints twice (doc.duplicates) holds both requirements, each labeled with its table.
  const twice = out_.find((x) => x.row.id === r.id);
  if (twice && (doc.duplicates ?? []).includes(r.id)) twice.row.text = `(Table ${twice.table}) ${twice.row.text}\n\n(Table ${r.table}) ${text}`;
  else if (twice) problems.push(`${r.id} (page ${r.page}) is printed twice.`);
  else out_.push({ dg, n: Number(n), table: r.table, row: { id: r.id, parent: dg, title: "", text, type: "Requirement" } });
}
for (const d of doc.duplicates ?? []) if (!/^\(Table \d+\) /.test(out_.find((x) => x.row.id === d)?.row.text ?? "")) problems.push(`${d} isn't printed twice.`);
// Where a document's IDs aren't printed in order (doc.order "number"), each digraph's numbers must still run without a
// gap, and its requirements are listed by number.
if (doc.order === "number") {
  out_.sort((a, b) => a.n - b.n);
  for (const dg of Object.keys(doc.digraphs)) {
    const ns = out_.filter((x) => x.dg === dg).map((x) => x.n);
    if (ns.some((n, k) => n !== ns[0] + k) || ns[0] > 1) problems.push(`${dg}'s numbers don't run without a gap: ${ns.join(", ")}.`);
  }
}
// Footnote marks (raised numbers) in the tables are left out; they must be the ones listed.
const marks = rows.marks.map((m) => m.t);
if (marks.join() !== (doc.marks ?? []).join()) problems.push(`Footnote marks left out: ${rows.marks.map((m) => `${m.t} after "${m.after}" (page ${m.page})`).join(", ") || "none"}; expected ${(doc.marks ?? []).join(", ") || "none"}.`);
for (const dg of Object.keys(doc.digraphs)) if (!last.has(dg)) problems.push(`Digraph ${dg} has no requirements.`);

const csvRows = [];
for (const [dg, title] of Object.entries(doc.digraphs)) {
  csvRows.push({ id: dg, parent: "", title, text: "", type: "Domain" });
  for (const x of out_) if (x.dg === dg) csvRows.push(x.row);
}
const reqs = csvRows.filter((r) => r.type === "Requirement").length;
if (csvRows.length !== doc.counts.rows || reqs !== doc.counts.requirements) problems.push(`Counts: ${csvRows.length} rows, ${reqs} requirements; expected ${doc.counts.rows} and ${doc.counts.requirements}.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, doc.file), csv(csvRows));
console.log(`${doc.file}: ${csvRows.length} rows, ${reqs} requirements.`);
