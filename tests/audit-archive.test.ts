import { test } from "node:test";
import assert from "node:assert/strict";
import { hashEntry, verifyChain, GENESIS, type ChainRow, type AuditRow } from "../src/lib/audit-chain-core.ts";
import { archiveCut, archiveInfo, checkArchive, verifySeries, cutoffFor, archiveFileName, FORMAT, type AuditDoc } from "../src/lib/audit-archive-core.ts";

const row = (id: number, day: number): AuditRow => ({ id, at: `2026-0${day}-01 10:00:00`, user_id: 1, username: "a", system_id: null, action: `Event ${id}`, entity: null, entity_id: null, details: null });
function chain(rows: AuditRow[], unsealed = 0): ChainRow[] {
  let prev = GENESIS;
  return rows.map((r, i) => {
    if (i < unsealed) return { ...r, prev_hash: null, hash: null };
    const hash = hashEntry(prev, r); const out = { ...r, prev_hash: prev, hash }; prev = hash; return out;
  });
}
const all = chain([1, 2, 3, 4, 5, 6].map((id) => row(id, id)), 1);
const part = (d: AuditDoc) => ({ anchor: d.archive!.anchor, entries: d.entries });
const doc = (entries: ChainRow[], anchor: string): AuditDoc => ({ format: FORMAT, version: 1, kind: "archive", archive: archiveInfo(entries, anchor), entries });

test("cut: oldest contiguous run before the cutoff, held back by the forwarding cursor", () => {
  assert.equal(archiveCut(all, "2026-04-01 00:00:00", null), 3);
  assert.equal(archiveCut(all, "2026-04-01 00:00:00", 2), 2);
  assert.equal(archiveCut(all, "2026-01-01 00:00:00", null), null);
  assert.equal(cutoffFor(new Date("2026-11-28T12:00:00Z"), 365), "2025-11-28 12:00:00");
});

test("archives verify alone and, with the live log, as one chain across the cut", () => {
  const a1 = doc(all.slice(0, 2), GENESIS);
  const a2 = doc(all.slice(2, 4), a1.archive!.last_hash!);
  const live = all.slice(4);
  assert.equal(checkArchive(a1), null);
  assert.equal(checkArchive(a2), null);
  assert.equal(archiveFileName(a2.archive!), "audit-archive-00000003-00000004.json.gz");
  assert.equal(verifyChain(live, a2.archive!.last_hash!).ok, true, "live log verifies from the anchor");
  assert.equal(verifyChain(live).ok, false, "but not from genesis");
  const s = verifySeries([{ anchor: GENESIS, entries: live }, part(a2), part(a1)]);
  assert.deepEqual([s.result.ok, s.rows, s.anchor, s.result.unsealed], [true, 6, GENESIS, 1]);
  const gap = verifySeries([part(a1), { anchor: a2.archive!.last_hash!, entries: live }]);
  assert.equal(gap.result.ok, false, "a missing archive in the middle is caught");
});

test("a tampered or mismatched archive is refused", () => {
  const a = doc(all.slice(0, 3), GENESIS);
  assert.match(checkArchive({ ...a, entries: a.entries.map((r) => (r.id === 3 ? { ...r, action: "x" } : r)) })!, /Entry 3/);
  assert.match(checkArchive({ ...a, entries: a.entries.slice(0, 2) })!, /does not match/);
  assert.match(checkArchive({ ...a, archive: { ...a.archive!, last_hash: GENESIS } })!, /last hash/);
  assert.match(checkArchive({ ...a, kind: "export" })!, /Not a RAMP audit archive/);
});
