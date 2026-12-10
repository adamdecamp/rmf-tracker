// Dates read from spreadsheet cells: a text date names a calendar day wherever the server runs, and impossible
// days are refused. The time zone is set east of UTC, where a UTC conversion moved dates a day earlier.
process.env.TZ = "Australia/Sydney";
import { test } from "node:test";
import assert from "node:assert/strict";
import { cellDate } from "../src/lib/xlsx-read-core.ts";

test("text dates keep their day east of UTC", () => {
  assert.equal(new Date(2026, 10, 3).getTimezoneOffset() < 0, true, "the test runs east of UTC");
  assert.equal(cellDate("Nov 3, 2026"), "2026-11-03");
  assert.equal(cellDate("3 November 2026"), "2026-11-03");
  assert.equal(cellDate("11/03/2026"), "2026-11-03");
  assert.equal(cellDate("2026-11-03"), "2026-11-03");
  assert.equal(cellDate("46022"), "2025-12-31", "Excel serial");
});

test("impossible days are refused", () => {
  for (const v of ["13/45/2026", "2/30/2027", "2026-02-30", "2026-13-01T00:00:00Z", "not a date"]) assert.equal(cellDate(v), null, v);
});
