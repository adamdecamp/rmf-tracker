import { test } from "node:test";
import assert from "node:assert/strict";
import { shownError, errorRef } from "../src/lib/error-core.ts";

const sqlite = (message: string) => Object.assign(new Error(message), { code: "ERR_SQLITE_ERROR", errcode: 19 });

test("the app's own messages are shown as written", () => {
  assert.deepEqual(shownError(new Error("Choose a file to upload."), "E-1"), { text: "Choose a file to upload.", internal: false, detail: "Error: Choose a file to upload." });
});

test("database constraint failures read plainly, without table or column names", () => {
  const u = shownError(sqlite("UNIQUE constraint failed: users.username"), "E-1");
  assert.equal(u.internal, false);
  assert.ok(!u.text.includes("users"), u.text);
  assert.match(u.text, /already exists/);
  assert.match(shownError(sqlite("FOREIGN KEY constraint failed"), "E-1").text, /linked to other records/);
  assert.match(shownError(sqlite("NOT NULL constraint failed: poam_items.weakness"), "E-1").text, /required value/);
  assert.match(shownError(sqlite("database is locked"), "E-1").text, /busy/);
});

test("bugs and unexpected database errors show only a reference", () => {
  for (const e of [new TypeError("Cannot read properties of undefined (reading 'id')"), new RangeError("Invalid time value"), sqlite("no such column: x.y"), "a string", null]) {
    const s = shownError(e, "E-ABC123");
    assert.equal(s.internal, true);
    assert.match(s.text, /reference E-ABC123/);
    assert.ok(!/undefined|Invalid time|no such column/.test(s.text), s.text);
  }
  assert.match(shownError(new TypeError("boom"), "E-1").detail, /TypeError: boom/, "the detail keeps the real error for the log");
});

test("error references are short and stable in form", () => {
  assert.equal(errorRef(() => 0), "E-000000");
  assert.match(errorRef(), /^E-[0-9A-F]{6}$/);
});
