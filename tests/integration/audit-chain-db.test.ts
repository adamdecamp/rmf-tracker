// The audit log's hash chain (AU-9) as audit() writes it to the database: intact after normal use, and broken at the
// right entry by an edit, a deletion or an insertion made outside the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, get, setSetting } from "../../src/lib/db.ts";
import { audit } from "../../src/lib/auth.ts";
import { verifyAuditChain, chainHead, chainAnchor, GENESIS } from "../../src/lib/audit-chain.ts";
import { user } from "./fixtures.ts";

const write = (n: number, tag: string) => { const u = user(); for (let i = 0; i < n; i++) audit(u, `TEST ${tag} ${i}`, { details: { i } }); };
const lastId = () => get<{ id: number }>("SELECT MAX(id) AS id FROM audit_log")!.id;

test("entries written by audit() verify, and the head is the newest entry", () => {
  write(5, "plain");
  const r = verifyAuditChain();
  assert.equal(r.ok, true, JSON.stringify(r.firstBad));
  assert.equal(r.firstBad, null);
  assert.equal(r.checked + r.unsealed, r.total);
  const head = chainHead()!;
  assert.equal(head.id, lastId());
  assert.equal(r.head, head.hash);
  assert.equal(chainAnchor(), GENESIS);
});

test("an edited entry breaks the chain at that entry", () => {
  write(3, "edit");
  const id = lastId() - 1;
  const was = get<{ details: string }>("SELECT details FROM audit_log WHERE id = ?", id)!.details;
  run("UPDATE audit_log SET details = ? WHERE id = ?", '{"i":99}', id);
  const r = verifyAuditChain();
  assert.equal(r.ok, false);
  assert.equal(r.firstBad!.id, id);
  assert.match(r.firstBad!.reason, /Contents changed/);
  run("UPDATE audit_log SET details = ? WHERE id = ?", was, id);
  assert.equal(verifyAuditChain().ok, true, "putting it back restores the chain");
});

test("a deleted entry in the middle breaks the chain at the next one", () => {
  write(3, "delete");
  const id = lastId() - 1;
  const row = get<Record<string, string | number | null>>("SELECT * FROM audit_log WHERE id = ?", id)!;
  run("DELETE FROM audit_log WHERE id = ?", id);
  const r = verifyAuditChain();
  assert.equal(r.ok, false);
  assert.equal(r.firstBad!.id, id + 1);
  assert.match(r.firstBad!.reason, /does not link/i);
  const cols = Object.keys(row);
  run(`INSERT INTO audit_log(${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => row[c]));
  assert.equal(verifyAuditChain().ok, true);
});

test("an entry inserted without a hash after the chain started is caught", () => {
  write(1, "insert");
  run("INSERT INTO audit_log(at, username, action) VALUES (datetime('now'), 'intruder', 'TEST forged')");
  const id = lastId();
  const r = verifyAuditChain();
  assert.equal(r.ok, false);
  assert.equal(r.firstBad!.id, id);
  assert.match(r.firstBad!.reason, /no hash/);
  run("DELETE FROM audit_log WHERE id = ?", id);
  assert.equal(verifyAuditChain().ok, true);
});

test("after archiving, the oldest live entry must link to the recorded anchor", () => {
  write(4, "archive");
  const first = get<{ id: number }>("SELECT MIN(id) AS id FROM audit_log")!.id;
  const cut = get<{ id: number; hash: string }>("SELECT id, hash FROM audit_log WHERE id = ?", first + 2)!;
  // As the archiver does: entries up to the cut leave the database, and the chain continues from the last one's hash.
  run("DELETE FROM audit_log WHERE id <= ?", cut.id);
  assert.equal(verifyAuditChain().ok, false, "without the anchor the first live entry doesn't start the chain");
  setSetting("audit_chain_anchor", cut.hash);
  const r = verifyAuditChain();
  assert.equal(r.ok, true, JSON.stringify(r.firstBad));
  assert.equal(r.anchor, cut.hash);
  setSetting("audit_chain_anchor", "f".repeat(64));
  assert.match(verifyAuditChain().firstBad!.reason, /archived entries/);
  setSetting("audit_chain_anchor", cut.hash);
});
