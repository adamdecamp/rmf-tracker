// Dates from forms and imports (isoDate): a text date names a calendar day wherever the server runs, and impossible
// days are refused. The time zone is set east of UTC, where a UTC conversion moved dates a day earlier.
process.env.TZ = "Asia/Tokyo";
import { test } from "node:test";
import assert from "node:assert/strict";
import { isoDate } from "../src/lib/inventory-core.ts";

test("isoDate keeps the day east of UTC and accepts the usual forms", () => {
  assert.equal(new Date(2026, 10, 3).getTimezoneOffset() < 0, true, "the test runs east of UTC");
  assert.equal(isoDate(""), null);
  assert.equal(isoDate("2026-11-03"), "2026-11-03");
  assert.equal(isoDate("11/03/2026"), "2026-11-03");
  assert.equal(isoDate("Nov 3, 2026"), "2026-11-03");
  assert.equal(isoDate("3 November 2026"), "2026-11-03");
  assert.equal(isoDate("46022"), "2025-12-31", "Excel serial");
  assert.equal(isoDate("2028-02-29"), "2028-02-29", "leap day");
});

test("isoDate refuses days that don't exist and junk", () => {
  for (const v of ["2026-02-30", "2027-02-29", "2026-13-01", "13/45/2026", "2/30/2027", "soon", "123456"]) assert.throws(() => isoDate(v), /is not a date/, v);
});
