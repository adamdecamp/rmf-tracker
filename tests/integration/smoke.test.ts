import { test } from "node:test";
import assert from "node:assert/strict";

test("the server modules load against a fresh database", async () => {
  const db = await import("../../src/lib/db.ts");
  assert.match(db.DATA_DIR, /ramp-int-/);
  const v = db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'schema_version'");
  assert.ok(Number(v?.value) >= 89, `schema ${v?.value}`);
});
