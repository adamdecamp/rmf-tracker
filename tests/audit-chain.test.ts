import { test } from "node:test";
import assert from "node:assert/strict";
import { hashEntry, verifyChain, GENESIS, type ChainRow, type AuditRow } from "../src/lib/audit-chain-core.ts";

const base = (id: number, action: string): AuditRow => ({ id, at: `2026-11-28 10:00:0${id}`, user_id: 1, username: "admin.test", system_id: id % 2 ? 1 : null, action, entity: null, entity_id: null, details: id === 2 ? '{"x":1}' : null });
function chain(rows: AuditRow[]): ChainRow[] {
  let prev = GENESIS;
  return rows.map((r) => { const hash = hashEntry(prev, r); const out = { ...r, prev_hash: prev, hash }; prev = hash; return out; });
}

test("an intact chain verifies; earlier unsealed rows are counted", () => {
  const rows = chain([base(3, "Login"), base(4, "Saved"), base(5, "Logout")]);
  const unsealed = [1, 2].map((id) => ({ ...base(id, "Old"), prev_hash: null, hash: null }));
  const r = verifyChain([...unsealed, ...rows]);
  assert.deepEqual([r.ok, r.checked, r.unsealed, r.head], [true, 3, 2, rows[2].hash]);
});

test("edits, deletions, insertions and stripped hashes are caught at the first bad entry", () => {
  const rows = chain([base(1, "Login"), base(2, "Approved ATO"), base(3, "Logout"), base(4, "Login")]);
  const edited = rows.map((r) => (r.id === 2 ? { ...r, action: "Denied ATO" } : r));
  assert.deepEqual(verifyChain(edited).firstBad, { id: 2, reason: "Contents changed after it was written." });
  const detailEdit = rows.map((r) => (r.id === 2 ? { ...r, details: '{"x":2}' } : r));
  assert.equal(verifyChain(detailEdit).firstBad?.id, 2);
  const deleted = rows.filter((r) => r.id !== 2);
  assert.match(verifyChain(deleted).firstBad!.reason, /deleted, inserted or reordered/);
  assert.equal(verifyChain(deleted).firstBad!.id, 3);
  const rehashed = rows.map((r) => (r.id === 2 ? { ...r, action: "Denied ATO", hash: hashEntry(r.prev_hash!, { ...r, action: "Denied ATO" }) } : r));
  assert.equal(verifyChain(rehashed).firstBad?.id, 3, "re-hashing one entry still breaks the next link");
  const stripped = rows.map((r) => (r.id === 3 ? { ...r, hash: null, prev_hash: null } : r));
  assert.match(verifyChain(stripped).firstBad!.reason, /no hash after the chain started/);
  assert.equal(verifyChain(rows).ok, true);
});
