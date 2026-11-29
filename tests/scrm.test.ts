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
  assert.throws(() => parseSbom('<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:spdx="http://spdx.org/rdf/terms#"/>'), /SPDX RDF\/XML is not supported/);
  assert.throws(() => parseSbom('<project xmlns="http://maven.apache.org/POM/4.0.0"/>'), /isn't a CycloneDX BOM/);
  assert.throws(() => parseSbom('<bom xmlns="http://cyclonedx.org/schema/bom/1.5"><components>'), /never closes/);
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

test("CycloneDX XML reads the same as its JSON form", () => {
  assert.deepEqual(parseSbom(fx("app.cdx.xml")), parseSbom(fx("app.cdx.json")));
});

test("CycloneDX XML: prefixes, newer tools, license expressions, entities and CDATA", () => {
  const s = parseSbom(`<?xml version="1.0"?>
<b:bom xmlns:b="http://cyclonedx.org/schema/bom/1.6" version="2" serialNumber="urn:uuid:11111111-2222-3333-4444-555555555555">
  <b:metadata><b:timestamp>2026-11-20T00:00:00Z</b:timestamp>
    <b:tools><b:components><b:component type="application"><b:name>cdxgen</b:name><b:version>11.0</b:version></b:component></b:components></b:tools>
    <b:authors><b:author><b:name>Build &amp; Release</b:name></b:author></b:authors>
  </b:metadata>
  <b:components>
    <!-- a comment holding <b:component> is skipped -->
    <b:component type="library" bom-ref="a&gt;1"><b:name><![CDATA[left<pad]]></b:name><b:version>1.3.0</b:version>
      <b:licenses><b:expression>MIT OR Apache-2.0</b:expression></b:licenses><b:cpe>cpe:2.3:a:x:leftpad:1.3.0:*:*:*:*:*:*:*</b:cpe></b:component>
  </b:components>
</b:bom>`);
  assert.deepEqual([s.format, s.specVersion, s.serial, s.created, s.authors], ["CycloneDX", "1.6", "urn:uuid:11111111-2222-3333-4444-555555555555", "2026-11-20T00:00:00Z", "Build & Release; cdxgen 11.0"]);
  assert.deepEqual(s.packages, [{ ref: "a>1", name: "left<pad", version: "1.3.0", supplier: "", purl: "", cpe: "cpe:2.3:a:x:leftpad:1.3.0:*:*:*:*:*:*:*", licenses: "MIT OR Apache-2.0", hash: "" }]);
});

test("the XML reader refuses what it shouldn't expand or can't read", async () => {
  const { parseXml, kid, kids, textOf } = await import("../src/lib/xml-core.ts");
  const a = parseXml(`<a x="1>2" y='q'><b/><c>t &amp; u<![CDATA[<raw>]]>&#65;&#x42;&nbsp;</c><c/></a>`);
  assert.deepEqual([a.name, a.attrs, a.children.map((n) => n.name), kids(a, "c").length], ["a", { x: "1>2", y: "q" }, ["b", "c", "c"], 2]);
  assert.equal(textOf(a, "c"), "t & u<raw>AB&nbsp;", "only the predefined entities and numeric references are expanded");
  assert.equal(kid(a, "z"), undefined);
  assert.throws(() => parseXml('<!DOCTYPE a [<!ENTITY x "yyyy">]><a>&x;</a>'), /DTD or entity/);
  assert.throws(() => parseXml("<a><b></a>"), /closes <a> where it isn't open/);
  assert.throws(() => parseXml("<a/><b/>"), /more than one root/);
  assert.throws(() => parseXml("<a><b></b>"), /never closes <a>/);
  assert.throws(() => parseXml("<a><!-- open"), /comment is never closed/);
  assert.throws(() => parseXml("<a x=\"1>"), /tag is never closed/);
  assert.throws(() => parseXml("<a>".repeat(300) + "</a>".repeat(300)), /nested too deeply/);
  assert.throws(() => parseXml("just text"), /no XML element/);
});
