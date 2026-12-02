import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { parseProfileRows, KNOWN_FAMILIES } from "../src/lib/profiles-core.ts";
import { parseCsv } from "../src/lib/table-core.ts";

const dir = new URL("../data/profiles/", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8")) as { profiles: { file: string; sha256: string; family: string; edition: string; requirements: number; license_note: string }[] };

test("each bundled profile matches its recorded hash, parses cleanly, and has the published number of requirements", () => {
  assert.equal(manifest.profiles.length, 2);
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

test("CSF 2.0 has its six Functions and no withdrawn CSF 1.1 subcategories; ASVS has chapters V1 to V17", () => {
  const csf = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-csf-2.0.csv", dir), "utf8"))).reqs;
  assert.deepEqual(csf.filter((r) => !r.parent_ref).map((r) => r.ref), ["GV", "ID", "PR", "DE", "RS", "RC"]);
  assert.ok(!csf.some((r) => r.ref === "ID.BE-02" || r.ref === "PR.IP-01"), "withdrawn CSF 1.1 items are left out");
  assert.ok(csf.some((r) => r.ref === "GV.OC-01" && /mission/.test(r.text)));
  const asvs = parseProfileRows(parseCsv(fs.readFileSync(new URL("owasp-asvs-5.0.0.csv", dir), "utf8"))).reqs;
  assert.equal(asvs.filter((r) => !r.parent_ref).length, 17);
  assert.ok(asvs.filter((r) => r.kind === "Requirement").every((r) => /^Level [123]$/.test(r.title)));
});
