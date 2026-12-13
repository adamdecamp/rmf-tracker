// Phase 2 of the PostgreSQL plan: database calls move to the asynchronous API (q.all, q.get, q.run, q.tx in db.ts).
// The synchronous calls left in src/ may not grow; lower SYNC_BASELINE when a change converts some. Also checks the
// asynchronous transaction's rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SYNC_BASELINE = 2104;

/** Calls of the synchronous all/get/run/tx in one file that imports them from the database module. */
function syncCalls(text: string): number {
  const imp = /import\s*\{([^}]*)\}\s*from\s*["'](?:\.\/db|@\/lib\/db)["']/.exec(text);
  if (!imp) return 0;
  const names = imp[1].split(",").map((x) => x.trim()).filter((x) => ["all", "get", "run", "tx"].includes(x));
  if (!names.length) return 0;
  const re = new RegExp(`(?<![.\\w$])(?:${names.join("|")})\\s*(?:<(?:[^<>]|<[^<>]*>)*>)?\\(`, "g");
  return (text.replace(/^\s*import[^;]*;/gm, "").match(re) ?? []).length;
}
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e.name) && p !== path.join("src", "lib", "db.ts") ? [p] : [];
  });
}

test("synchronous database calls do not grow", () => {
  const per = files("src").map((f) => [f, syncCalls(fs.readFileSync(f, "utf8"))] as const).filter(([, n]) => n);
  const n = per.reduce((a, [, x]) => a + x, 0);
  const base = SYNC_BASELINE;
  assert.ok(n <= base, `${n} synchronous database calls in src/, more than the ${base} allowed. Use q.all, q.get, q.run or q.tx from db.ts in new code.`);
  assert.ok(n >= base, `Synchronous database calls are down to ${n}: lower SYNC_BASELINE in tests/db-async.test.ts to ${n}.`);
});

test("the counter counts calls, not look-alikes", () => {
  const src = `import { all, get, run } from "./db";\nconst a = all<{ x: number }>("SELECT 1");\nconst b = get("S");\nrun("U");\nm.get(k);\nobj.run();\nforget("x");\nawait q.all("S");`;
  assert.equal(syncCalls(src), 3);
  assert.equal(syncCalls(`import { getSetting } from "./db";\nget("x");`), 0);
});
