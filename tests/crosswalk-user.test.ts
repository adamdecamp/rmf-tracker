import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCrosswalk, pairSuggestions } from "../src/lib/crosswalk-user-core.ts";

const A = new Set(["A.5.1", "A.5.15"]), B = new Set(["CC6.1", "CC6.2"]);
const names = { from: "ISO 2022", to: "SOC 2 2017" };

test("crosswalk sheet: with or without a header; relationships checked; unknown identifiers named by row", () => {
  assert.deepEqual(parseCrosswalk([["A.5.15", "CC6.1"], ["A.5.15", "CC6.1"], ["A.5.1", "CC6.2"]], A, B, names).pairs.map((p) => [p.from_ref, p.to_ref, p.relation]),
    [["A.5.15", "CC6.1", "Related"], ["A.5.1", "CC6.2", "Related"]], "no header, duplicates dropped");
  const h = parseCrosswalk([["ISO control", "SOC criterion", "Relationship"], ["A.5.15", "CC6.1", "equal"], ["A.5.1", "CC6.2", ""]], A, B, names);
  assert.deepEqual(h.pairs.map((p) => p.relation), ["Equal", "Related"]); assert.deepEqual(h.errors, []);
  const bad = parseCrosswalk([["A.5.15", "CC9.9"], ["X", "CC6.1"], ["A.5.1", ""], ["A.5.1", "CC6.1", "Kinda"]], A, B, names);
  assert.equal(bad.errors.length, 3);
  assert.match(bad.errors[0], /Row 1: "CC9\.9" is not a requirement of SOC 2 2017/);
  assert.match(bad.errors[1], /Row 2: "X" is not a requirement of ISO 2022/);
  assert.match(bad.errors[2], /Row 3: both identifiers are needed/);
  assert.match(parseCrosswalk([["Requirement A", "Requirement B", "Relationship"], ["A.5.1", "CC6.1", "Kinda"]], A, B, names).errors[0], /relationship "Kinda" is not one of/);
});

test("crosswalk suggestions: accepted mappings on the other side; Equal is Medium, others Low", () => {
  const s = pairSuggestions([{ ref: "CC6.1", kind: "Requirement" }, { ref: "CC6.2", kind: "Requirement" }],
    [{ mine: "CC6.1", theirs: "A.5.15", relation: "Equal" }, { mine: "CC6.2", theirs: "A.5.1", relation: "Related" }],
    new Map([["A.5.15", [7]], ["A.5.1", [8]]]), new Set(["8|CC6.2"]), "TEST xw", "ISO 2022");
  assert.deepEqual(s.map((x) => [x.control_id, x.req_ref, x.confidence]), [[7, "CC6.1", "Medium"]]);
  assert.match(s[0].basis, /Through the crosswalk "TEST xw": this control's accepted mapping to ISO 2022 A\.5\.15 \(equal\)/);
});
