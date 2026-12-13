// The asynchronous database API (PostgreSQL plan, phase 2): the same answers as the synchronous calls, transactions that
// commit, roll back and nest, and the rule that a transaction may wait only on the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run, q } from "../../src/lib/db.ts";

run("CREATE TABLE IF NOT EXISTS zz_async (id INTEGER PRIMARY KEY, v TEXT NOT NULL)");

test("q.all, q.get and q.run answer as all, get and run do", async () => {
  const r = await q.run("INSERT INTO zz_async(v) VALUES (?)", "a");
  assert.equal(r.changes, 1);
  assert.deepEqual((await q.all<{ v: string }>("SELECT v FROM zz_async")).map((x) => x.v), all<{ v: string }>("SELECT v FROM zz_async").map((x) => x.v));
  assert.equal((await q.get<{ v: string }>("SELECT v FROM zz_async WHERE v = ?", "a"))?.v, get<{ v: string }>("SELECT v FROM zz_async WHERE v = ?", "a")?.v);
  assert.equal(await q.get("SELECT v FROM zz_async WHERE v = 'none'"), undefined);
});

test("a transaction commits its work, and rolls all of it back when the body throws", async () => {
  await q.tx(async () => { await q.run("INSERT INTO zz_async(v) VALUES ('t1')"); await q.run("INSERT INTO zz_async(v) VALUES ('t2')"); });
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM zz_async WHERE v IN ('t1','t2')")!.n, 2);
  await assert.rejects(q.tx(async () => { await q.run("INSERT INTO zz_async(v) VALUES ('t3')"); throw new Error("stop"); }), /stop/);
  assert.equal(get("SELECT 1 AS x FROM zz_async WHERE v = 't3'"), undefined);
});

test("a nested transaction belongs to the outer one", async () => {
  await assert.rejects(q.tx(async () => {
    await q.tx(async () => { await q.run("INSERT INTO zz_async(v) VALUES ('inner')"); });
    throw new Error("outer fails");
  }));
  assert.equal(get("SELECT 1 AS x FROM zz_async WHERE v = 'inner'"), undefined);
});

test("a transaction that waits on something other than the database is rolled back with an error", async () => {
  await assert.rejects(q.tx(async () => {
    await q.run("INSERT INTO zz_async(v) VALUES ('slow')");
    await new Promise((r) => setTimeout(r, 5));
  }), /waited on something other than the database/);
  assert.equal(get("SELECT 1 AS x FROM zz_async WHERE v = 'slow'"), undefined);
  // and the connection is usable afterwards
  await q.tx(async () => { await q.run("INSERT INTO zz_async(v) VALUES ('after')"); });
  assert.ok(get("SELECT 1 AS x FROM zz_async WHERE v = 'after'"));
});
