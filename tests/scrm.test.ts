import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseSbom, sbomQuality, isOpenVuln, prohibitedMatch, parseProhibited, DEFAULT_PROHIBITED } from "../src/lib/scrm-core.ts";

const fx = (f: string) => fs.readFileSync(new URL(`./fixtures/sbom/${f}`, import.meta.url), "utf8");

test("CycloneDX JSON: nested components, suppliers, licenses, hashes and VEX", () => {
  const s = parseSbom(fx("app.cdx.json"));
  assert.equal(s.format, "CycloneDX");
  assert.equal(s.specVersion, "1.5");
  assert.equal(s.subject, "mission-portal 4.2.0");
  assert.equal(s.authors, "Example sbom-gen 2.1");
  assert.deepEqual(s.packages.map((p) => p.name), ["express", "body-parser", "log4j-core", "camera-sdk"]);
  assert.equal(s.packages[0].licenses, "MIT");
  assert.equal(s.packages[2].hash, "SHA-256:abc123");
  assert.equal(s.vulns.length, 2);
  assert.deepEqual([s.vulns[0].id, s.vulns[0].severity, s.vulns[0].state, isOpenVuln(s.vulns[0]), isOpenVuln(s.vulns[1])], ["CVE-2021-44228", "critical", "exploitable", true, false]);
  const q = sbomQuality(s);
  assert.deepEqual([q.noSupplier, q.noVersion, q.noId, q.meetsMinimum], [1, 1, 1, false]);
});

test("SPDX JSON and tag-value", () => {
  const j = parseSbom(fx("agent.spdx.json"));
  assert.deepEqual([j.format, j.specVersion, j.subject, j.authors], ["SPDX", "SPDX-2.3", "endpoint-agent 7.1", "Example Vendor; spdx-builder-1.0"]);
  assert.deepEqual(j.packages.map((p) => [p.name, p.version, p.supplier]), [["endpoint-agent", "7.1", "Example Vendor"], ["openssl", "3.0.13", "OpenSSL Software Foundation"], ["zlib", "", ""]]);
  assert.match(j.packages[1].cpe, /^cpe:2\.3:a:openssl/);
  assert.equal(j.packages[2].purl, "pkg:generic/zlib");
  const t = parseSbom(fx("fw.spdx"));
  assert.deepEqual([t.format, t.subject, t.authors, t.created], ["SPDX", "switch-firmware", "fw-scan-3", "2026-09-01T00:00:00Z"]);
  assert.deepEqual(t.packages.map((p) => [p.name, p.version, p.supplier, p.purl, p.hash]), [["busybox", "1.36.1", "BusyBox Project", "pkg:generic/busybox@1.36.1", ""], ["dropbear", "2022.83", "", "", "SHA256:0f0f0f"]]);
  assert.equal(sbomQuality(t).noSupplier, 1);
});

test("unsupported and invalid input", () => {
  assert.throws(() => parseSbom('<bom xmlns="http://cyclonedx.org/schema/bom/1.5"/>'), /CycloneDX XML/);
  assert.throws(() => parseSbom("{ nope"), /not valid JSON/);
  assert.throws(() => parseSbom('{"a":1}'), /neither/);
  assert.throws(() => parseSbom("hello"), /Not a recognized SBOM/);
});

test("prohibited sources: whole-word matches", () => {
  assert.equal(prohibitedMatch("Hangzhou Hikvision Digital Technology", DEFAULT_PROHIBITED)?.name, "Hikvision");
  assert.equal(prohibitedMatch("ZTE Corporation", DEFAULT_PROHIBITED)?.name, "ZTE");
  assert.equal(prohibitedMatch("Aztec Systems", DEFAULT_PROHIBITED), null, "no match inside another word");
  assert.equal(prohibitedMatch("Kaspersky Lab", DEFAULT_PROHIBITED)?.basis, "FY2018 NDAA §1634; FAR 52.204-23");
  assert.equal(parseProhibited("bad").length, DEFAULT_PROHIBITED.length);
  assert.deepEqual(parseProhibited('[{"name":"Acme","pattern":"acme widgets"}]'), [{ name: "Acme", pattern: "acme widgets", basis: "" }]);
  assert.equal(prohibitedMatch("ACME-Widgets Inc", parseProhibited('[{"name":"Acme","pattern":"acme widgets"}]'))?.name, "Acme");
});
