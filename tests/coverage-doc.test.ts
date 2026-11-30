import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderCoverage, COVERAGE, BUILT_IN, FORMATS } from "../src/lib/coverage-doc-core.ts";

test("docs/COVERAGE.md is what the code says (run pnpm docs:coverage after changing the catalog, profiles or formats)", () => {
  const doc = fs.readFileSync(path.join(import.meta.dirname, "..", "docs", "COVERAGE.md"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(doc, renderCoverage());
});

test("every coverage entry uses one of the six named categories, and formats are kept apart from frameworks", () => {
  for (const x of [...BUILT_IN, ...FORMATS]) assert.ok((COVERAGE as readonly string[]).includes(x.coverage), x.name);
  assert.ok(!BUILT_IN.some((b) => /STIX|SARIF|CycloneDX|SPDX|TAXII/.test(b.name)), "exchange formats are not listed as frameworks");
  assert.equal(FORMATS.find((f) => f.name.startsWith("TAXII"))!.coverage, "Implemented, awaiting credentials or representative data", "TAXII is implemented but not yet verified with a vendor server");
});
