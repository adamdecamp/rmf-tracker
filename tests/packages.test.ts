import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, parseRange, inRange, rangeText } from "../src/lib/versions-core.ts";
import { purlParts, parsePackageQuery, sbomPackageMatches, inventoryMatches, queryVersion, queryText } from "../src/lib/packages-core.ts";

test("versions order the way releases do, across ecosystems", () => {
  const before: [string, string][] = [
    ["2.9", "2.10"], ["2.0-beta9", "2.0"], ["2.0-beta9", "2.0-beta10"], ["2.0-beta9", "2.0-rc1"], ["2.0-rc1", "2.0.0"], ["2.0-rc1", "2.0.1"],
    ["1.1.1", "1.1.1k"], ["1.1.1k", "1.1.1l"], ["1.0a1", "1.0"], ["1.0.dev1", "1.0a1"], ["1.0-rc1", "1.0-SNAPSHOT"], ["1.0-SNAPSHOT", "1.0"],
    ["1.0", "1.0-sp1"], ["1.0", "1.0.post1"], ["2.3.4", "2.3.4-1ubuntu1"], ["2.0", "1:1.0"], ["1.0~rc1", "1.0"],
  ];
  for (const [a, b] of before) {
    assert.equal(compareVersions(a, b), -1, `${a} < ${b}`);
    assert.equal(compareVersions(b, a), 1, `${b} > ${a}`);
  }
  for (const [a, b] of [["2.0", "2.0.0"], ["1.0.Final", "1.0"], ["v2.1", "2.1"], ["1.0rc1", "1.0-cr1"], ["2.14.1", "2.14.1"]]) assert.equal(compareVersions(a, b), 0, `${a} = ${b}`);
  assert.equal(compareVersions("latest", "1.0"), null, "no digits: can't be placed");
  assert.equal(compareVersions("", "1.0"), null);
});

test("affected-version ranges as advisories write them", () => {
  // Log4Shell (CVE-2021-44228): 2.0-beta9 through 2.14.1.
  for (const text of [">=2.0-beta9 <2.15.0", "2.0-beta9 - 2.14.1", "2.0-beta9 to 2.14.1", ">= 2.0-beta9 <= 2.14.1"]) {
    const { range, error } = parseRange(text);
    assert.equal(error, undefined, text);
    const hit = (v: string) => inRange(v, range);
    assert.deepEqual(["2.14.1", "2.0-beta9", "2.0", "2.11.0"].map(hit), [true, true, true, true], text);
    assert.deepEqual(["2.15.0", "2.0-beta8", "1.2.17", "2.17.1"].map(hit), [false, false, false, false], text);
    assert.deepEqual(["", "unknown"].map(hit), [null, null], "a version that can't be placed is neither in nor out");
  }
  assert.deepEqual(parseRange("before 2.17.1").range, [[{ op: "<", v: "2.17.1" }]]);
  assert.deepEqual(parseRange("prior to 2.17.1").range, [[{ op: "<", v: "2.17.1" }]]);
  assert.deepEqual(parseRange("up to 2.14.1").range, [[{ op: "<=", v: "2.14.1" }]]);
  const x = parseRange("2.14.x").range;
  assert.deepEqual(["2.14", "2.14.0", "2.14.1", "2.15", "2.140", "2.1"].map((v) => inRange(v, x)), [true, true, true, false, false, false]);
  assert.deepEqual(parseRange("1.1.1x").range, [[{ op: "=", v: "1.1.1x" }]], "a letter release, not a wildcard");
  const alt = parseRange(">=2.0 <2.15.0, 2.16.0 || =2.12.1").range;
  assert.deepEqual(["2.16.0", "2.12.1", "2.14.0", "2.15.0", "2.17.0"].map((v) => inRange(v, alt)), [true, true, true, false, false]);
  assert.equal(rangeText(alt), ">=2.0 <2.15.0 || 2.16.0 || 2.12.1");
  assert.equal(inRange("2.0", parseRange("!=2.0").range), false);
  assert.equal(parseRange("newest").error, '"newest" is not a version.');
  assert.equal(parseRange("< ").error, '"<" is not a version.');
  assert.deepEqual(parseRange("  ,  ").range, []);
});

test("package URLs, CPEs and names are read from what was asked for", () => {
  assert.deepEqual(purlParts("pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1?type=jar#x"), { type: "maven", namespace: "org.apache.logging.log4j", name: "log4j-core", version: "2.14.1" });
  assert.deepEqual(purlParts("pkg:npm/%40angular/core@16.0.0"), { type: "npm", namespace: "@angular", name: "core", version: "16.0.0" });
  assert.deepEqual(purlParts("pkg:npm/@angular/core"), { type: "npm", namespace: "@angular", name: "core", version: "" });
  assert.equal(purlParts("log4j-core"), null);
  assert.deepEqual(parsePackageQuery("cpe:2.3:a:apache:log4j:*:*:*:*:*:*:*:*"), { kind: "cpe", prefix: "cpe:2.3:a:apache:log4j", vendor: "apache", product: "log4j", version: "" });
  const c22 = parsePackageQuery("cpe:/a:apache:log4j:2.14.1")!;
  assert.deepEqual(c22, { kind: "cpe", prefix: "cpe:2.3:a:apache:log4j:2.14.1", vendor: "apache", product: "log4j", version: "2.14.1" });
  assert.equal(queryVersion(c22), "2.14.1");
  assert.equal(parsePackageQuery("cpe:2.3:a:apache"), null, "a CPE needs a product");
  assert.equal(parsePackageQuery("   "), null);
  assert.equal(queryText(parsePackageQuery("pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1")!), "pkg:maven/org.apache.logging.log4j/log4j-core");
  assert.equal(queryVersion(parsePackageQuery("pkg:npm/lodash@4.17.20")!), "4.17.20");
});

test("which SBOM packages and inventory items are the package asked for", () => {
  const pkgs = [
    { name: "log4j-core", purl: "", cpe: "" },
    { name: "org.apache.logging.log4j:log4j-core", purl: "", cpe: "" },
    { name: "Log4j Core", purl: "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1", cpe: "cpe:2.3:a:apache:log4j:2.14.1:*:*:*:*:*:*:*" },
    { name: "log4j-core-extras", purl: "", cpe: "cpe:2.3:a:apache:log4jx:1.0:*:*:*:*:*:*:*" },
    { name: "log4j-api", purl: "pkg:maven/org.apache.logging.log4j/log4j-api@2.14.1", cpe: "" },
  ];
  const which = (q: string, contains = false) => pkgs.map((p, i) => (sbomPackageMatches(p, parsePackageQuery(q)!, contains) ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(which("log4j-core"), [0, 1, 2]);
  assert.deepEqual(which("LOG4J-CORE"), [0, 1, 2], "names match regardless of case");
  assert.deepEqual(which("org.apache.logging.log4j:log4j-core"), [1, 2]);
  assert.deepEqual(which("log4j-core", true), [0, 1, 2, 3]);
  assert.deepEqual(which("pkg:maven/org.apache.logging.log4j/log4j-core"), [2], "a package URL matches only packages that carry one");
  assert.deepEqual(which("pkg:maven/log4j-core@2.15.0"), [2], "no namespace: any group; the version is not part of the match");
  assert.deepEqual(which("pkg:npm/log4j-core"), [], "another ecosystem");
  assert.deepEqual(which("cpe:2.3:a:apache:log4j"), [2], "a CPE matches at a field boundary (not log4jx)");
  assert.deepEqual(which("cpe:/a:apache:log4j:2.14.1"), [2]);

  const exch = { vendor: "Microsoft", name: "Exchange Server 2016" };
  assert.equal(inventoryMatches(exch, parsePackageQuery("cpe:2.3:a:microsoft:exchange_server")!), true);
  assert.equal(inventoryMatches(exch, parsePackageQuery("cpe:2.3:a:apache:exchange_server")!), false, "vendor differs");
  assert.equal(inventoryMatches(exch, parsePackageQuery("exchange server")!), true);
  assert.equal(inventoryMatches({ vendor: "Apache", name: "log4j-core 2.14" }, parsePackageQuery("pkg:maven/org.apache.logging.log4j/log4j-core")!), true);
  assert.equal(inventoryMatches({ vendor: "Apache", name: "log4j-core-extras" }, parsePackageQuery("pkg:maven/org.apache.logging.log4j/log4j-core")!), false, "whole words only");
});
