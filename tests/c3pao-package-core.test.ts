import { test } from "node:test";
import assert from "node:assert/strict";
import { sspHtml, readme } from "../src/lib/c3pao-package-core.ts";

test("the plan page escapes what it shows and carries the banner at top and bottom", () => {
  const h = sspHtml({ title: "TEST plan", version: "2", requirements: [{ id: "3.1.1", title: "Limit access", text: "x", status: "Implemented", statement: "<script>alert(1)</script>" }] }, { banner: "CUI", note: "TEST note" });
  assert.ok(!h.includes("<script>alert"));
  assert.match(h, /&lt;script&gt;/);
  assert.equal(h.split('<div class="banner">CUI</div>').length - 1, 2);
});

test("the README lists every file and the notes", () => {
  const r = readme({ system: "TEST sys", organization: "TEST org", assessment: "TEST a", target: "CMMC Level 2 (C3PAO)", scope: "", cage: "", uid: "", sspRef: "", status: "In progress", result: "Not assessed",
    generatedAt: "2026-12-10 10:00 UTC", generatedBy: "TEST", banner: "", notes: ["TEST note"], files: [{ path: "results/results.csv", bytes: 10 }] });
  assert.match(r, /CMMC Assessment Scope: not recorded/);
  assert.match(r, /results\/results\.csv \(10 bytes\)/);
  assert.match(r, /- TEST note/);
});
