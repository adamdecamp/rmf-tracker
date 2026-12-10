// Paging for the integration API: whatever the query says, limit and offset are whole numbers SQLite accepts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all } from "../../src/lib/db.ts";
import { page } from "../../src/lib/integ-api.ts";

const p = (qs: string) => page(new URLSearchParams(qs));

test("page: defaults and bounds", () => {
  assert.deepEqual(p(""), { limit: 200, offset: 0 });
  assert.deepEqual(p("limit=50&offset=100"), { limit: 50, offset: 100 });
  assert.deepEqual(p("limit=5000&offset=-3"), { limit: 1000, offset: 0 });
  assert.deepEqual(p("limit=abc&offset=xyz"), { limit: 200, offset: 0 });
  assert.deepEqual(p("limit=-1"), { limit: 1, offset: 0 });
});

test("page: fractional and huge values become whole numbers that SQLite accepts", () => {
  for (const qs of ["limit=2.5&offset=1.5", "limit=0.5", "offset=1e20", "limit=1e3&offset=9007199254740993"]) {
    const { limit, offset } = p(qs);
    assert.ok(Number.isSafeInteger(limit) && Number.isSafeInteger(offset), qs);
    assert.doesNotThrow(() => all("SELECT 1 LIMIT ? OFFSET ?", limit + 1, offset), qs);
  }
  assert.deepEqual(p("limit=2.5&offset=1.5"), { limit: 2, offset: 1 });
});
