// Builds data/attack/enterprise-attack.json from two published files:
//   1. MITRE ATT&CK Enterprise v16.1 in STIX 2.1, from https://github.com/mitre-attack/attack-stix-data
//      (enterprise-attack/enterprise-attack-16.1.json), under the ATT&CK Terms of Use (see NOTICE).
//   2. The Center for Threat-Informed Defense's mappings of NIST SP 800-53 Rev. 5 to ATT&CK 16.1, from Mappings Explorer
//      (https://ctid.mitre.org/mappings/external/nist/, nist_800_53-rev5_attack-16.1-enterprise.csv), Apache-2.0.
//
//   node scripts/convert-attack.mjs enterprise-attack-16.1.json nist_800_53-rev5_attack-16.1-enterprise.csv data/attack/enterprise-attack.json
//
// Kept: tactics in matrix order; techniques and sub-techniques that are neither revoked nor deprecated, with their ATT&CK
// ID, name, tactics, platforms and the first paragraph of the description (citations and links reduced to their text);
// and for each technique the SP 800-53 controls the mappings say mitigate it, or that it has no mitigation to map.
// Nothing else (groups, software, campaigns, detections) is bundled. The converter stops if the two files disagree on
// the ATT&CK version, or if a mapped technique is not in the STIX file.
import fs from "node:fs";
import crypto from "node:crypto";

const [, , stixFile, csvFile, out] = process.argv;
if (!stixFile || !csvFile || !out) { console.error("Usage: node scripts/convert-attack.mjs <enterprise-attack-16.1.json> <mappings.csv> <output.json>"); process.exit(1); }
const must = (c, what) => { if (!c) { console.error(`Stopped: ${what}`); process.exit(1); } };
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

const VERSION = "16.1";
const stix = JSON.parse(fs.readFileSync(stixFile, "utf8"));
const objects = stix.objects ?? [];
const live = (o) => !o.revoked && !o.x_mitre_deprecated;
const attackRef = (o) => (o.external_references ?? []).find((r) => r.source_name === "mitre-attack");

/** First paragraph, with "(Citation: …)" removed and Markdown links and code reduced to their text. */
function summary(text) {
  const para = String(text ?? "").split(/\n\s*\n/)[0];
  let s = para.replace(/\(Citation:[^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/<code>([^<]*)<\/code>/g, "$1").replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
  if (s.length > 700) { const cut = s.lastIndexOf(". ", 700); s = cut > 200 ? s.slice(0, cut + 1) : s.slice(0, 700).trimEnd() + "…"; }
  return s;
}

const matrix = objects.find((o) => o.type === "x-mitre-matrix" && live(o));
must(matrix, "the STIX file has an Enterprise matrix");
const tacticById = new Map(objects.filter((o) => o.type === "x-mitre-tactic").map((o) => [o.id, o]));
const tactics = matrix.tactic_refs.map((ref, i) => {
  const t = tacticById.get(ref);
  must(t, `tactic ${ref} is in the file`);
  return { id: attackRef(t).external_id, short: t.x_mitre_shortname, name: t.name, order: i + 1, summary: summary(t.description) };
});
const tacticShort = new Set(tactics.map((t) => t.short));

const techniques = objects.filter((o) => o.type === "attack-pattern" && live(o)).map((o) => {
  const id = attackRef(o)?.external_id;
  must(/^T\d{4}(\.\d{3})?$/.test(id ?? ""), `technique ${o.id} has an ATT&CK ID`);
  const tac = (o.kill_chain_phases ?? []).filter((p) => p.kill_chain_name === "mitre-attack").map((p) => p.phase_name).filter((p) => tacticShort.has(p));
  return { id, name: o.name, tactics: tac, platforms: o.x_mitre_platforms ?? [], summary: summary(o.description) };
}).sort((a, b) => a.id.localeCompare(b.id));
const ids = new Set(techniques.map((t) => t.id));
must(techniques.length > 500, `the file has the Enterprise techniques (found ${techniques.length})`);

// CSV with quoted fields (descriptions and comments may hold commas).
function parseCsv(text) {
  const rows = []; let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(field); field = ""; } else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; } else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const rows = parseCsv(fs.readFileSync(csvFile, "utf8"));
must(rows.length > 4000, `the mappings file has rows (found ${rows.length})`);
const controls = new Map(), unmappable = new Set(), skipped = new Set();
for (const r of rows) {
  must(r.attack_version === VERSION, `mapping row for ${r.attack_object_id} is for ATT&CK ${VERSION} (found ${r.attack_version})`);
  must(r.mapping_framework === "nist_800_53" && r.mapping_framework_version === "rev5", "mapping rows are for SP 800-53 Rev. 5");
  // A few rows name Mobile techniques (T1521.003 SSL Pinning); they are not in the Enterprise file and are left out.
  if (!ids.has(r.attack_object_id)) { skipped.add(`${r.attack_object_id} ${r.attack_object_name}`); continue; }
  if (r.mapping_type === "non_mappable") { unmappable.add(r.attack_object_id); continue; }
  must(r.mapping_type === "mitigates", `mapping type ${r.mapping_type} is known`);
  const m = /^([A-Z]{2})-0*(\d+)$/.exec(r.capability_id);
  must(m, `control ID ${r.capability_id} reads as an SP 800-53 base control`);
  const cid = `${m[1].toLowerCase()}-${m[2]}`;
  if (!controls.has(r.attack_object_id)) controls.set(r.attack_object_id, new Set());
  controls.get(r.attack_object_id).add(cid);
}
must(skipped.size <= 10, `at most a few mapped techniques are missing from the STIX file (found ${skipped.size}: ${[...skipped].join(", ")})`);
if (skipped.size) console.log(`Not in Enterprise ATT&CK, left out: ${[...skipped].join(", ")}`);
const ctlSort = (a, b) => { const [fa, na] = a.split("-"), [fb, nb] = b.split("-"); return fa.localeCompare(fb) || Number(na) - Number(nb); };
const mitigatedBy = Object.fromEntries([...controls].sort(([a], [b]) => a.localeCompare(b)).map(([t, s]) => [t, [...s].sort(ctlSort)]));

const data = {
  format: "rmf-tracker-attack/1",
  domain: "enterprise",
  version: VERSION,
  notice: "© 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation. Mappings of NIST SP 800-53 Rev. 5 to ATT&CK by the Center for Threat-Informed Defense, © 2024 MITRE, Apache License 2.0.",
  sources: [
    { name: "MITRE ATT&CK Enterprise v16.1 (STIX 2.1)", url: "https://github.com/mitre-attack/attack-stix-data", file: "enterprise-attack-16.1.json", sha256: sha(stixFile) },
    { name: "Center for Threat-Informed Defense, NIST SP 800-53 Rev. 5 mappings to ATT&CK 16.1", url: "https://ctid.mitre.org/mappings/external/nist/", file: "nist_800_53-rev5_attack-16.1-enterprise.csv", sha256: sha(csvFile) },
  ],
  tactics,
  techniques,
  mitigatedBy,
  unmappable: [...unmappable].sort(),
};
fs.mkdirSync(new URL(".", `file://${out.startsWith("/") ? out : `${process.cwd()}/${out}`}`).pathname, { recursive: true });
fs.writeFileSync(out, JSON.stringify(data) + "\n");
console.log(`${tactics.length} tactics, ${techniques.length} techniques, ${Object.keys(mitigatedBy).length} with mapped controls, ${unmappable.size} without a mitigation to map, ${new Set(Object.values(mitigatedBy).flat()).size} controls used.`);
