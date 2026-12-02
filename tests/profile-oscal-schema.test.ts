// Framework profile OSCAL exports (catalog and assessment results) validated against NIST's published OSCAL 1.1.2 JSON
// schemas (tests/fixtures/oscal-1.1.2, from usnistgov/OSCAL release v1.1.2) with Ajv.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { profileCatalog, profileAssessmentResults } from "../src/lib/profile-oscal-core.ts";

const require = createRequire(import.meta.url);
const Ajv = require("ajv").default ?? require("ajv");
const addFormats = require("ajv-formats").default ?? require("ajv-formats");
const validator = (file: string) => {
  const ajv = new Ajv({ strict: false, allErrors: true }); addFormats(ajv);
  return ajv.compile(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "oscal-1.1.2", file), "utf8")));
};
const why = (v: { errors?: { instancePath: string; message?: string; params?: unknown }[] | null }) => (v.errors ?? []).slice(0, 8).map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`).join("\n");
/** Real v5-style UUIDs, as the server's uuidFor makes them (the schema checks the UUID pattern). */
const uuid = (...p: (string | number)[]) => { const h = crypto.createHash("sha1").update(p.join(":")).digest(); h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80; const x = h.subarray(0, 16).toString("hex"); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`; };

const reqs = [
  { ref: "GV", parent_ref: "", title: "Govern", text: "Govern text", kind: "Domain" },
  { ref: "GV.OC", parent_ref: "GV", title: "Context", text: "", kind: "Domain" },
  { ref: "GV.OC-01", parent_ref: "GV.OC", title: "", text: "Mission is understood", kind: "Requirement" },
  { ref: "4.1", parent_ref: "", title: "Context of the organization", text: "Licensed text", kind: "Requirement" },
  { ref: "4.1(a)", parent_ref: "4.1", title: "Sub", text: "", kind: "Requirement" },
];

test("profile catalog export validates against NIST's OSCAL 1.1.2 catalog schema (open and licensed text)", () => {
  const v = validator("oscal_catalog_schema.json");
  for (const content of ["Openly licensed", "Customer-provided"]) {
    const doc = profileCatalog({ id: 1, title: "CSF", edition: "2.0", publisher: "NIST", source: "https://example.test", license_note: "", content }, reqs, uuid, "2026-11-30T00:00:00Z");
    assert.ok(v(doc), `${content}:\n${why(v)}`);
  }
});

test("profile assessment results export validates against NIST's OSCAL 1.1.2 assessment-results schema", () => {
  const v = validator("oscal_assessment-results_schema.json");
  const a = { id: 7, name: "TEST", status: "Completed", type: "Internal readiness", system: "Sys", as_of: null, period_start: "2026-01-01", period_end: "2026-06-30", created_at: "2026-01-02 00:00:00", completed_at: "2026-07-01 00:00:00" };
  const r = (req_ref: string, result: string) => ({ req_ref, result, note: "n", justification: "j", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", assessed_at: "2026-03-01 09:00:00" });
  const bare = { ...r("GV.OC-01", "Satisfied"), implementation: "", evidence: " " };
  for (const results of [[r("GV.OC-01", "Satisfied"), r("4.1", "Partially satisfied"), r("4.1(a)", "Not assessed")], [r("4.1(a)", "Not assessed")], [bare]]) {
    const doc = profileAssessmentResults({ ...a, formal_ref: "" }, { id: 1, title: "CSF", edition: "2.0" }, reqs, results, ["Completed"], uuid, "2026-11-30T00:00:00Z", "profile-catalog.json");
    assert.ok(v(doc), `${results.length} result(s):\n${why(v)}`);
  }
});
