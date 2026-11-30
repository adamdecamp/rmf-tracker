import { test } from "node:test";
import assert from "node:assert/strict";
import { pageStart, pageOf, pageHref, AUDIT_PAGE } from "../src/lib/audit-page-core.ts";

test("audit log pages: newest first, an Older link only when there is more", () => {
  const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from - i }));
  assert.deepEqual(pageOf(rows(500, AUDIT_PAGE + 1)).older, 500 - AUDIT_PAGE + 1, "the next page starts below the last one shown");
  assert.equal(pageOf(rows(500, AUDIT_PAGE + 1)).rows.length, AUDIT_PAGE);
  assert.equal(pageOf(rows(50, 50)).older, null, "last page");
  assert.equal(pageOf([]).older, null);
  assert.equal(pageStart("120"), 120);
  for (const bad of [undefined, "", "0", "-5", "1.5", "x"]) assert.equal(pageStart(bad), 0);
  assert.equal(pageHref("/admin/audit", "", null), "/admin/audit");
  assert.equal(pageHref("/admin/audit", "Viewed personnel", 301), "/admin/audit?q=Viewed+personnel&before=301");
});
