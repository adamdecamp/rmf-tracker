// Builds data/frameworks/frameworks.json (NIST SP 800-171 Rev 2 and Rev 3, SP 800-171A, CMMC Levels 1-3) from the
// official source files, and records where each came from with its SHA-256. The build stops if any count the
// sources state (110 requirements, 320 objectives, the 32 CFR 170.24 point lists, ...) does not match.
//
// Usage: node --experimental-strip-types scripts/build-frameworks.mjs <folder-with-sources> [retrieved-date] [ecfr-date]
// The folder holds the five files named below, downloaded from the URLs listed with them. The eCFR date is the
// point-in-time date used in the eCFR URLs (it defaults to the retrieved date).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { buildBundle } = await import(pathToFileURL(path.join(root, "src", "lib", "frameworks-build-core.ts")).href);

const dir = process.argv[2];
const retrieved = process.argv[3] ?? new Date().toISOString().slice(0, 10);
if (!dir) { console.error("Usage: build-frameworks.mjs <folder-with-sources> [retrieved-date] [ecfr-date]"); process.exit(2); }

const FILES = {
  r2: { file: "SP_800_171_2_0_0.json", title: "NIST SP 800-171 Rev 2 (CPRT export)", url: "https://csrc.nist.gov/extensions/nudp/services/json/nudp/framework/version/SP_800_171_2_0_0/export/json?element=all" },
  a: { file: "SP_800_171A_1_0_0.json", title: "NIST SP 800-171A, June 2018 (CPRT export)", url: "https://csrc.nist.gov/extensions/nudp/services/json/nudp/framework/version/SP_800_171A_1_0_0/export/json?element=all",
    note: "CPRT titles this export \"Assessing Enhanced Security Requirements for Controlled Unclassified Information\"; its content and document link are SP 800-171A (June 2018): 110 requirements, 320 determination statements." },
  r3: { file: "NIST_SP800-171_rev3_catalog.json", title: "NIST SP 800-171 Rev 3 with SP 800-171A Rev 3 (OSCAL catalog)", url: "https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-171/rev3/json/NIST_SP800-171_rev3_catalog.json" },
  cfr: { file: "title-32-part-170.xml", title: "32 CFR Part 170, CMMC Program (eCFR)", url: "https://www.ecfr.gov/api/versioner/v1/full/{date}/title-32.xml?part=170" },
  far: { file: "title-48-52.204-21.xml", title: "48 CFR 52.204-21, Basic Safeguarding of Covered Contractor Information Systems (eCFR)", url: "https://www.ecfr.gov/api/versioner/v1/full/{date}/title-48.xml?part=52&section=52.204-21" },
};
const asOf = process.argv[4] ?? retrieved;

const text = {}, sources = [];
for (const [key, f] of Object.entries(FILES)) {
  const p = path.join(dir, f.file);
  if (!fs.existsSync(p)) { console.error(`Missing ${f.file} (from ${f.url})`); process.exit(2); }
  const buf = fs.readFileSync(p);
  text[key] = buf.toString("utf8");
  sources.push({ key, title: f.title, url: f.url.replace("{date}", asOf), retrieved, sha256: crypto.createHash("sha256").update(buf).digest("hex"), bytes: buf.length, ...(f.note ? { note: f.note } : {}) });
}
const bundle = buildBundle(text, sources, retrieved);
const r3 = sources.find((s) => s.key === "r3");
r3.version = `${bundle.r3.version} (${bundle.r3.published})`;
const out = path.join(root, "data", "frameworks", "frameworks.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(bundle));
const { cmmc, r2 } = bundle;
console.log(`SP 800-171 R2: ${r2.reqs.length} requirements, ${r2.reqs.reduce((k, r) => k + r.objectives.length, 0)} objectives`);
console.log(`SP 800-171 R3: ${bundle.r3.reqs.filter((r) => !r.withdrawn).length} requirements (+${bundle.r3.reqs.filter((r) => r.withdrawn).length} withdrawn), ${bundle.r3.reqs.reduce((k, r) => k + r.objectives.length, 0)} objectives`);
console.log(`CMMC: Level 1 ${cmmc.l1.length}, Level 2 ${cmmc.l2.length} (${cmmc.rules.l2_total_points} points), Level 3 ${cmmc.l3.length}`);
console.log(`Wrote ${path.relative(root, out)} (${fs.statSync(out).size} bytes)`);
