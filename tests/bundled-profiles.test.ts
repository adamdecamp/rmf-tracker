import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { parseProfileRows, KNOWN_FAMILIES } from "../src/lib/profiles-core.ts";
import { parseCsv } from "../src/lib/table-core.ts";

const dir = new URL("../data/profiles/", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8")) as { profiles: { file: string; sha256: string; family: string; edition: string; requirements: number; license_note: string }[] };

test("each bundled profile matches its recorded hash, parses cleanly, and has the published number of requirements", () => {
  assert.equal(manifest.profiles.length, 3);
  for (const p of manifest.profiles) {
    const data = fs.readFileSync(new URL(p.file, dir));
    assert.equal(crypto.createHash("sha256").update(data).digest("hex"), p.sha256, `${p.file} hash`);
    const { reqs, errors } = parseProfileRows(parseCsv(data.toString("utf8")));
    assert.deepEqual(errors, [], p.file);
    assert.equal(reqs.filter((r) => r.kind === "Requirement").length, p.requirements, `${p.file} requirements`);
    assert.ok(p.license_note.length > 20, `${p.file} carries its license`);
  }
});

test("the bundled CSF 2.0 informative references match their hash: every Subcategory, identifiers only, 800-53 included", () => {
  const refs = (manifest as any).references as { file: string; sha256: string; family: string; edition: string; references: number; sources: number; caveat: string }[];
  assert.equal(refs.length, 1);
  const data = fs.readFileSync(new URL(refs[0].file, dir));
  assert.equal(crypto.createHash("sha256").update(data).digest("hex"), refs[0].sha256);
  const rows = parseCsv(data.toString("utf8")).slice(1).filter((r) => r[0]);
  assert.equal(rows.length, refs[0].references); assert.equal(new Set(rows.map((r) => r[1])).size, refs[0].sources);
  const csf = new Set(parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-csf-2.0.csv", dir), "utf8"))).reqs.filter((r) => r.kind === "Requirement").map((r) => r.ref));
  assert.equal(new Set(rows.map((r) => r[0])).size, 106);
  assert.ok(rows.every((r) => csf.has(r[0]) && r[2].length > 0 && r[2].length < 200), "every row is a CSF 2.0 Subcategory and a short identifier");
  assert.equal(rows.filter((r) => r[1] === "SP 800-53 Rev 5.2.0").length, 740);
  assert.ok(rows.some((r) => r[1] === "ISO/IEC 27001:2022") && rows.some((r) => r[1] === "PCI DSS") && rows.some((r) => r[1] === "CIS Controls v8.1"));
  assert.match(refs[0].caveat, /not an official NIST publication/);
});

test("known profiles say which edition is bundled, and only those that are", () => {
  const bundled = KNOWN_FAMILIES.filter((k) => k.bundled).map((k) => `${k.family} ${k.bundled}`).sort();
  assert.deepEqual(bundled, manifest.profiles.map((p) => `${p.family} ${p.edition}`).sort());
});

test("DHS 4300A 13.3: the 800-53 families as headings, statements ID'd in order, DHS's text and numbering kept", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dhs-4300a-13.3.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref),
    ["AC", "AT", "AU", "CA", "CM", "CP", "IA", "IR", "MA", "MP", "PT", "PS", "PE", "PL", "PM", "RA", "SA", "SC", "SI", "SR"]);
  assert.ok(r.filter((x) => x.kind === "Requirement").every((x) => /^[A-Z]{2}\.\d+$/.test(x.ref)), "never 800-53 control IDs such as AC-2");
  assert.deepEqual(r.filter((x) => x.parent_ref === "AT" && x.kind === "Domain").map((x) => x.title),
    ["Cybersecurity Awareness and Training Program", "Initial Basic and Annual Refresher Cybersecurity Awareness Training", "Role-based Training", "Privacy", "Rules of Behavior & General Information"]);
  assert.equal(by.get("CA.5")!.title, "Numbered 2) in the directive", "where DHS's numbering restarts, the title says so");
  assert.match(by.get("AC.3")!.text, /phishing-resistant authentication methods for public-facing systems/);
  assert.match(by.get("CP.8")!.text, /^8\. Maintain Vital Records:\n/, "a nested list stays in its statement");
  assert.match(by.get("AT.9")!.text, /refresher training each fiscal year, thereafter\./, "text after an escaped line break in the PDF is kept");
  assert.match(by.get("SR")!.title, /placeholder for policy in development/);
  assert.ok(!r.some((x) => /[\x80-\x9f]|\\/.test(x.text)), "no stray PDF escapes or control characters");
});

test("CSF 2.0 has its six Functions and no withdrawn CSF 1.1 subcategories; ASVS has chapters V1 to V17", () => {
  const csf = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-csf-2.0.csv", dir), "utf8"))).reqs;
  assert.deepEqual(csf.filter((r) => !r.parent_ref).map((r) => r.ref), ["GV", "ID", "PR", "DE", "RS", "RC"]);
  assert.ok(!csf.some((r) => r.ref === "ID.BE-02" || r.ref === "PR.IP-01"), "withdrawn CSF 1.1 items are left out");
  assert.ok(csf.some((r) => r.ref === "GV.OC-01" && /mission/.test(r.text)));
  const asvs = parseProfileRows(parseCsv(fs.readFileSync(new URL("owasp-asvs-5.0.0.csv", dir), "utf8"))).reqs;
  assert.equal(asvs.filter((r) => !r.parent_ref).length, 17);
  assert.ok(asvs.filter((r) => r.kind === "Requirement").every((r) => /^Level [123]$/.test(r.title)));
});
