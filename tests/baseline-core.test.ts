// The baseline the Select step suggests from a system's categorization.
import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestBaseline } from "../src/lib/baseline-core.ts";

test("suggested baseline: CNSSI 1253 for a Rev. 5 national security system, else SP 800-53B or Rev. 4 at the high-water mark", () => {
  assert.equal(suggestBaseline(null, "rev5", false), null);
  assert.equal(suggestBaseline("Moderate", "rev5", false), "nist-moderate");
  assert.equal(suggestBaseline("High", "rev4", false), "rev4-high");
  assert.equal(suggestBaseline("High", "rev5", true), "cnssi-high");
  assert.equal(suggestBaseline("Low", "rev4", true), "rev4-low", "CNSSI 1253 is bundled for Rev. 5 only");
});

test("a categorized national security system is suggested CNSSI 1253 by C/I/A", () => {
  assert.equal(suggestBaseline("High", "rev5", true, { c: "Moderate", i: "High", a: "Low" }), "cnssi-cia");
  assert.equal(suggestBaseline("High", "rev5", true, { c: null, i: "High", a: null }), "cnssi-high", "not all three set: one level");
  assert.equal(suggestBaseline("High", "rev5", false, { c: "Moderate", i: "High", a: "Low" }), "nist-high");
});
