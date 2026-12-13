// SQLite-only SQL may not grow (PostgreSQL plan, phase 1). Each "rewrite" rule's count across src/ must stay at or below
// its baseline here; when a change removes some, lower the number in the same change so the gain is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { RULES, countRules } from "../src/lib/sql-portability-core.ts";

const BASELINE: Record<string, number> = {
  "insert-or": 0,
  "collate-nocase": 24,
  "rowid": 52,
  "last-insert-rowid": 110,
  "pragma": 8,
  "json-each": 13,
  "sqlite-master": 1,
};

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e.name) && !e.name.startsWith("sql-portability-core") ? [p] : [];
  });
}
const totals: Record<string, number> = {};
const where: Record<string, string[]> = {};
for (const f of files("src")) {
  const c = countRules(fs.readFileSync(f, "utf8"));
  for (const [k, n] of Object.entries(c)) if (n) { totals[k] = (totals[k] ?? 0) + n; (where[k] ??= []).push(`${f} (${n})`); }
}

test("every rewrite rule has a baseline, and every shim rule has none", () => {
  for (const r of RULES) assert.equal(r.id in BASELINE, r.route === "rewrite", r.id);
});

for (const r of RULES.filter((x) => x.route === "rewrite")) {
  test(`SQLite-only "${r.id}" does not grow (use ${r.use})`, () => {
    const n = totals[r.id] ?? 0, base = BASELINE[r.id];
    assert.ok(n <= base, `${n} uses of ${r.id}, more than the ${base} allowed. Use ${r.use} instead. Found in:\n${(where[r.id] ?? []).join("\n")}`);
    assert.ok(n >= base, `${r.id} is down to ${n}: lower its baseline in tests/sql-portability.test.ts from ${base} to ${n}.`);
  });
}

test("the rules recognize what they are for", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(countRules("INSERT OR IGNORE INTO t; insert or replace into t; x COLLATE NOCASE; SELECT rowid; r.lastInsertRowid; datetime('now'); group_concat(DISTINCT x)")).filter(([, n]) => n)),
    { "insert-or": 2, "collate-nocase": 1, rowid: 1, "last-insert-rowid": 1, datetime: 1, "group-concat": 1 },
  );
  assert.equal(countRules("const rowidx = 1; myrowid").rowid, 0);
});
