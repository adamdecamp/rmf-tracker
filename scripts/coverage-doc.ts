// Writes docs/COVERAGE.md from the code (integration catalog, profile list, built-in frameworks and formats).
import fs from "node:fs";
import path from "node:path";
import { renderCoverage } from "../src/lib/coverage-doc-core.ts";
const out = path.join(import.meta.dirname, "..", "docs", "COVERAGE.md");
fs.writeFileSync(out, renderCoverage());
console.log(`Wrote ${out}`);
