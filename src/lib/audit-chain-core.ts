// Tamper-evident audit log (AU-9): each entry's hash covers its fields and the previous entry's hash, so editing,
// inserting or deleting an entry breaks the chain from that point. Pure.
import crypto from "node:crypto";

export type AuditRow = { id: number; at: string; user_id: number | null; username: string | null; system_id: number | null; action: string; entity: string | null; entity_id: string | null; details: string | null };
export const GENESIS = "0".repeat(64);

/** Stable text form of an entry (field order fixed; nulls explicit). */
export const canonical = (r: AuditRow) => JSON.stringify([r.id, r.at, r.user_id, r.username, r.system_id, r.action, r.entity, r.entity_id, r.details]);
export const hashEntry = (prev: string, r: AuditRow) => crypto.createHash("sha256").update(`${prev}\n${canonical(r)}`).digest("hex");

export type ChainRow = AuditRow & { prev_hash: string | null; hash: string | null };
export type ChainResult = { ok: boolean; checked: number; unsealed: number; head: string | null; firstBad: { id: number; reason: string } | null };

/** Recompute the chain in id order. Rows before the chain started (no hash) are counted, not checked.
 *  `anchor` is the hash the first sealed row must link to: GENESIS, or the last hash of the archive before these rows. */
export function verifyChain(rows: ChainRow[], anchor: string = GENESIS): ChainResult {
  let prev: string | null = null, checked = 0, unsealed = 0;
  for (const r of rows) {
    if (!r.hash) { if (prev) return { ok: false, checked, unsealed, head: prev, firstBad: { id: r.id, reason: "Entry has no hash after the chain started (written outside the app, or the hash was removed)." } }; unsealed++; continue; }
    const expectPrev = prev ?? anchor;
    if (r.prev_hash !== expectPrev) return { ok: false, checked, unsealed, head: prev, firstBad: { id: r.id, reason: prev ? "Does not link to the entry before it: an entry was deleted, inserted or reordered here." : anchor === GENESIS ? "The first sealed entry does not start the chain." : "The first entry does not link to the end of the archived entries before it." } };
    if (hashEntry(expectPrev, r) !== r.hash) return { ok: false, checked, unsealed, head: prev, firstBad: { id: r.id, reason: "Contents changed after it was written." } };
    prev = r.hash; checked++;
  }
  return { ok: true, checked, unsealed, head: prev, firstBad: null };
}
