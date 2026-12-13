import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// A database from before v141: a system_controls table without the copy mark, holding one documented control. Written
// before the app's database module opens it, so its migration runs on this row.
const src = fs.readFileSync(path.join(import.meta.dirname, "../../src/lib/db.ts"), "utf8");
const ddl = (table: string) => src.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`))![0];
fs.mkdirSync(process.env.RMF_DATA_DIR!, { recursive: true });
const old = new DatabaseSync(path.join(process.env.RMF_DATA_DIR!, "rmf.db"));
for (const t of ["systems", "controls", "system_controls"]) old.exec(ddl(t));
assert.equal(old.prepare("PRAGMA table_info(system_controls)").all().some((c) => /^copied_/.test((c as { name: string }).name)), false);
old.prepare("INSERT INTO systems(name) VALUES (?)").run("Legacy system");
old.prepare("INSERT INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('zy-1', 'rev5', 'zy', 'ZY-1', 'TEST control', 'zy-01')").run();
old.prepare("INSERT INTO system_controls(system_id, control_id, impl_statement, updated_at) VALUES (1, 'zy-1', 'Written long ago.', '2025-01-01 00:00:00')").run();
old.close();

const { all, get, run } = await import("../../src/lib/db.ts");
type Row = { impl_statement: string; copied_from: string | null; copied_at: string | null; updated_at: string };
const row = () => get<Row>("SELECT impl_statement, copied_from, copied_at, updated_at FROM system_controls WHERE system_id = 1 AND control_id = 'zy-1'")!;

test("upgrading adds the copy mark, leaves existing statements unmarked, and the mark ends when a statement changes", () => {
  const cols = all<{ name: string; notnull: number; dflt_value: string | null }>("PRAGMA table_info(system_controls)").filter((c) => /^copied_/.test(c.name));
  assert.deepEqual(cols.map((c) => [c.name, c.notnull, c.dflt_value]), [["copied_from", 0, null], ["copied_at", 0, null]]);
  assert.deepEqual([row().impl_statement, row().copied_from, row().copied_at, row().updated_at], ["Written long ago.", null, null, "2025-01-01 00:00:00"], "a statement from before is nobody's copy");
  assert.ok(Number(get<{ value: string }>("SELECT value FROM settings WHERE key = 'schema_version'")!.value) >= 141);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'org_statements'")!.n, 1);

  run("UPDATE system_controls SET copied_from = 'org', copied_at = '2026-01-02 03:04:05' WHERE system_id = 1");
  run("UPDATE system_controls SET impl_status = 'Implemented', impl_statement = impl_statement WHERE system_id = 1");
  assert.equal(row().copied_from, "org", "the same wording written back is still the copy");
  run("UPDATE system_controls SET impl_statement = 'Rewritten for this system.' WHERE system_id = 1");
  assert.deepEqual([row().impl_statement, row().copied_from, row().copied_at], ["Rewritten for this system.", null, null]);
});
