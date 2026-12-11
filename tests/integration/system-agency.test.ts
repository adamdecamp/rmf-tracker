import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// A database from before v140: a systems table without the supported_agency column, holding one system. Written before
// the app's database module opens it, so its migration runs on this row.
const src = fs.readFileSync(path.join(import.meta.dirname, "../../src/lib/db.ts"), "utf8");
const ddl = src.match(/CREATE TABLE IF NOT EXISTS systems \([\s\S]*?\n\);/)![0];
fs.mkdirSync(process.env.RMF_DATA_DIR!, { recursive: true });
const old = new DatabaseSync(path.join(process.env.RMF_DATA_DIR!, "rmf.db"));
old.exec(ddl);
assert.equal(old.prepare("PRAGMA table_info(systems)").all().some((c) => (c as { name: string }).name === "supported_agency"), false);
old.prepare("INSERT INTO systems(name) VALUES (?)").run("Legacy system");
old.close();

const { all, get, run } = await import("../../src/lib/db.ts");

test("upgrading adds a nullable supported_agency column and leaves existing systems unanswered", () => {
  const col = all<{ name: string; notnull: number; dflt_value: string | null }>("PRAGMA table_info(systems)").find((c) => c.name === "supported_agency");
  assert.ok(col, "column added");
  assert.equal(col!.notnull, 0);
  assert.equal(col!.dflt_value, null);
  assert.equal(get<{ supported_agency: string | null }>("SELECT supported_agency FROM systems WHERE name = 'Legacy system'")!.supported_agency, null);
  assert.ok(Number(get<{ value: string }>("SELECT value FROM settings WHERE key = 'schema_version'")!.value) >= 140);
  run("UPDATE systems SET supported_agency = 'N/A' WHERE name = 'Legacy system'");
  assert.equal(get<{ supported_agency: string }>("SELECT supported_agency FROM systems WHERE name = 'Legacy system'")!.supported_agency, "N/A");
});
