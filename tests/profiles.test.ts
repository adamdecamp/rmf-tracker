import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProfileRows, parseOscalCatalog, coverage, reviewProblem, KNOWN_FAMILIES, PROFILE_KINDS } from "../src/lib/profiles-core.ts";

test("a profile spreadsheet: ID required, parents must exist, types from the list, all rows or none", () => {
  const ok = parseProfileRows([["ID", "Parent", "Title", "Requirement text", "Type"], ["A.5", "", "Organizational controls", "", "Domain"], ["A.5.1", "A.5", "Policies", "Policies shall be defined.", ""], ["", "", "", "", ""]]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.reqs.map((r) => [r.ref, r.parent_ref, r.kind]), [["A.5", "", "Domain"], ["A.5.1", "A.5", "Requirement"]]);
  assert.match(parseProfileRows([["Title"], ["x"]]).errors[0], /No ID column/);
  const bad = parseProfileRows([["ID", "Parent", "Title", "Type"], ["1", "9", "x", ""], ["1", "", "dup", ""], ["2", "", "y", "Chapter"]]);
  assert.ok(bad.errors.some((e) => /appears twice/.test(e)));
  assert.ok(bad.errors.some((e) => /Chapter/.test(e)));
  assert.ok(bad.errors.some((e) => /parent 9 is not in the file/.test(e)));
});

test("an OSCAL catalog: groups are domains, controls and sub-controls are controls, statements become text", () => {
  const doc = { catalog: { metadata: { title: "Test Catalog", version: "2.0" }, groups: [{ id: "GV", title: "Govern", controls: [{ id: "GV.OC", title: "Context", parts: [{ name: "statement", prose: "Context is understood." }], controls: [{ id: "GV.OC-01", title: "Mission", parts: [{ name: "statement", prose: "The mission is understood." }] }] }] }] } };
  const r = parseOscalCatalog(doc);
  assert.deepEqual(r.errors, []);
  assert.equal(r.title, "Test Catalog"); assert.equal(r.version, "2.0");
  assert.deepEqual(r.reqs.map((x) => [x.ref, x.parent_ref, x.kind]), [["GV", "", "Domain"], ["GV.OC", "GV", "Control"], ["GV.OC-01", "GV.OC", "Control"]]);
  assert.equal(r.reqs[2].text, "The mission is understood.");
  assert.match(parseOscalCatalog({}).errors[0], /Not an OSCAL catalog/);
});

test("coverage counts only accepted mappings, explains its denominator, and leaves domains out", () => {
  const reqs = [{ ref: "D", kind: "Domain" }, { ref: "1", kind: "Requirement" }, { ref: "2", kind: "Requirement" }, { ref: "3", kind: "Requirement" }, { ref: "4", kind: "Requirement" }, { ref: "5", kind: "Requirement" }];
  const c = coverage(reqs, [
    { req_ref: "1", relation: "Full", review: "Accepted" },
    { req_ref: "2", relation: "Partial", review: "Accepted" }, { req_ref: "2", relation: "Full", review: "Rejected" },
    { req_ref: "3", relation: "Supporting", review: "Accepted" },
    { req_ref: "4", relation: "Full", review: "Awaiting review" },
  ]);
  assert.deepEqual({ total: c.total, full: c.full, partial: c.partial, supporting: c.supporting, awaiting: c.awaiting, unmapped: c.unmapped, excluded: c.excluded }, { total: 5, full: 1, partial: 1, supporting: 1, awaiting: 1, unmapped: 1, excluded: 1 });
  assert.equal(c.state.get("2"), "Partial", "a rejected full mapping does not count");
  assert.equal(c.state.get("4"), "Awaiting review", "an unreviewed mapping is not coverage");
  assert.match(c.explain, /1 of 5 requirements/);
  assert.match(c.explain, /not an assessment result/);
});

test("a mapping is accepted only by someone other than its author", () => {
  assert.match(reviewProblem({ review: "Accepted", createdBy: 3, reviewer: 3 })!, /Someone other/);
  assert.equal(reviewProblem({ review: "Accepted", createdBy: 3, reviewer: 4 }), null);
  assert.equal(reviewProblem({ review: "Rejected", createdBy: 3, reviewer: 3 }), null, "anyone may reject, the author too");
  assert.match(reviewProblem({ review: "Maybe", createdBy: 3, reviewer: 4 })!, /review decision/);
});

test("the known profile list covers the spec's priority and optional profiles with a kind and license note each", () => {
  for (const f of ["iso-27001", "soc2-tsc", "cis-controls", "cis-benchmarks", "pci-dss", "owasp-asvs", "nist-csf"]) assert.equal(KNOWN_FAMILIES.find((k) => k.family === f)?.priority, "Priority", f);
  for (const f of ["csa-ccm", "hitrust-csf", "isa-62443", "iso-27701", "iso-27017", "iso-27018", "iso-22301", "iso-42001"]) assert.equal(KNOWN_FAMILIES.find((k) => k.family === f)?.priority, "Optional", f);
  for (const k of KNOWN_FAMILIES) { assert.ok((PROFILE_KINDS as readonly string[]).includes(k.kind), k.family); assert.ok(k.license.length > 10, k.family); }
});

import { parseControlSheet, parseMappingSheet, MAPPING_CSV_HEAD } from "../src/lib/profiles-core.ts";

test("control sheet: ID and title required, duplicates refused", () => {
  const ok = parseControlSheet([["Control ID", "Title", "Statement", "Owner"], ["AC-ORG-01", "Access reviews", "Quarterly.", "issm.test"], ["", "", "", ""]]);
  assert.deepEqual(ok.errors, []); assert.equal(ok.rows[0].owner, "issm.test");
  assert.match(parseControlSheet([["Name"], ["x"]]).errors[0], /Control ID and Title/);
  const bad = parseControlSheet([["Control ID", "Title"], ["A", "x"], ["a", "y"], ["", "z"]]);
  assert.ok(bad.errors.some((e) => /appears twice/.test(e))); assert.ok(bad.errors.some((e) => /needs a control ID/.test(e)));
});

test("mapping sheet: relationship from the list, rationale always, limitations unless full; the export's columns round-trip", () => {
  const head = MAPPING_CSV_HEAD.slice();
  const row = (rel: string, lim: string, why = "Because.") => ["AC-ORG-01", "t", "ISO-27001", "2022", "A.5.15", rel, why, lim, "High", "Manual", "Accepted", "", ""];
  const ok = parseMappingSheet([head, row("Full", ""), row("partial", "Privileged only.").map((c, j) => (j === 4 ? "A.5.16" : c))]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.rows.map((r) => [r.family, r.req, r.relation, r.confidence]), [["iso-27001", "A.5.15", "Full", "High"], ["iso-27001", "A.5.16", "Partial", "High"]]);
  const bad = parseMappingSheet([head, row("Equivalent", ""), row("Partial", ""), row("Full", "", ""), row("Full", ""), row("Full", "")]);
  assert.ok(bad.errors.some((e) => /Equivalent/.test(e)));
  assert.ok(bad.errors.some((e) => /needs its limitations/.test(e)));
  assert.ok(bad.errors.some((e) => /needs a rationale/.test(e)));
  assert.ok(bad.errors.some((e) => /appears twice/.test(e)));
});
