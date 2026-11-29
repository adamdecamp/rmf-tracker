import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { parseQuery, likePattern, matchClause, snippet, highlight } from "../src/lib/search-core.ts";

test("parsing queries", () => {
  assert.deepEqual(parseQuery('  log4j "remote code" LOG4J x '), ["log4j", "remote code"]);
  assert.equal(parseQuery(" a "), null);
  assert.equal(parseQuery(""), null);
  assert.equal(parseQuery("a b c d e f g h i")?.length ?? 0, 0);
  assert.equal(parseQuery("aa bb cc dd ee ff gg")!.length, 6);
});

test("LIKE clauses are safe and match every term", () => {
  assert.equal(likePattern("50%_off\\"), "%50\\%\\_off\\\\%");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE t (a TEXT, b TEXT); INSERT INTO t VALUES ('Patch Log4j on web01', 'CVE-2021-44228'), ('100% done', NULL), ('web02', 'nothing');");
  const run = (terms: string[]) => { const m = matchClause(["a", "b"], terms); return (db.prepare(`SELECT a FROM t WHERE ${m.sql}`).all(...m.args) as { a: string }[]).map((r) => r.a); };
  assert.deepEqual(run(["log4j", "cve-2021"]), ["Patch Log4j on web01"]);
  assert.deepEqual(run(["web"]), ["Patch Log4j on web01", "web02"]);
  assert.deepEqual(run(["100%"]), ["100% done"]);
  assert.deepEqual(run(["0%"]), ["100% done"]);
  assert.deepEqual(run(["_"]), []);
});

test("snippets and highlighting", () => {
  const long = `${"x ".repeat(200)}the Log4j library ${"y ".repeat(200)}`;
  const s = snippet(long, ["log4j"]);
  assert.ok(s.includes("Log4j") && s.startsWith("…") && s.endsWith("…") && s.length <= 165);
  assert.equal(snippet("short text", ["zz"]), "short text");
  assert.deepEqual(highlight("Patch log4j now", ["LOG4J"]), [{ t: "Patch ", hit: false }, { t: "log4j", hit: true }, { t: " now", hit: false }]);
  assert.deepEqual(highlight("a (b) c", ["(b)"]).filter((p) => p.hit).map((p) => p.t), ["(b)"]);
});
