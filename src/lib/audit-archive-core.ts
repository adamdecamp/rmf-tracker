// Audit record retention (AU-11): which entries to archive, the archive document, and checks that an archive (or a
// series of archives plus the live log) still forms one unbroken hash chain. Pure.
import { verifyChain, GENESIS, type ChainRow, type ChainResult } from "./audit-chain-core.ts";

export const RETENTION_MIN_DAYS = 90;
export const RETENTION_MAX_DAYS = 3650;
export const FORMAT = "rmf-tracker-audit-log";

export type ArchiveInfo = { from_id: number; to_id: number; entries: number; first_at: string; last_at: string; anchor: string; last_hash: string | null };
export type AuditDoc = {
  format: typeof FORMAT; version: 1; kind?: "export" | "archive"; exported_at?: string; created_at?: string; exported_by?: string; created_by?: string;
  anchor?: string; archive?: ArchiveInfo; verification?: ChainResult; entries: ChainRow[];
};

/** "YYYY-MM-DD HH:MM:SS" (UTC, the audit log's format) for `days` before `now`. */
export function cutoffFor(now: Date, days: number) {
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
}

/** The last id of the oldest run of entries written before the cutoff, never past `limitId` (entries not yet forwarded
 *  to the SIEM stay). Entries are archived as a contiguous prefix so the remaining log still links to the archive. */
export function archiveCut(rows: { id: number; at: string }[], cutoff: string, limitId: number | null): number | null {
  let last: number | null = null;
  for (const r of rows) {
    if (r.at >= cutoff || (limitId != null && r.id > limitId)) break;
    last = r.id;
  }
  return last;
}

export function archiveInfo(entries: ChainRow[], anchor: string): ArchiveInfo {
  const head = verifyChain(entries, anchor).head;
  const first = entries[0], last = entries.at(-1);
  if (!first || !last) throw new Error("An archive needs at least one entry.");
  return { from_id: first.id, to_id: last.id, entries: entries.length, first_at: first.at, last_at: last.at, anchor, last_hash: head };
}

export const archiveFileName = (a: ArchiveInfo) => `audit-archive-${String(a.from_id).padStart(8, "0")}-${String(a.to_id).padStart(8, "0")}.json.gz`;

/** Check one archive document on its own: shape, counts, and that its entries chain from its anchor to its last hash. */
export function checkArchive(doc: AuditDoc): string | null {
  if (doc?.format !== FORMAT || doc.kind !== "archive" || !doc.archive || !Array.isArray(doc.entries)) return "Not a RAMP audit archive.";
  const a = doc.archive, e = doc.entries;
  if (!e.length || e.length !== a.entries || e[0]?.id !== a.from_id || e.at(-1)?.id !== a.to_id) return "The archive's entry list does not match its summary.";
  const r = verifyChain(e, a.anchor);
  if (!r.ok) return `Entry ${r.firstBad!.id}: ${r.firstBad!.reason}`;
  if (r.head !== a.last_hash) return "The archive's last hash does not match its entries.";
  return null;
}

/** Merge entries from several archives / exports (in any order) and verify them as one chain.
 *  The chain is anchored at the earliest part's anchor; if that is not GENESIS, earlier archives were not supplied. */
export function verifySeries(parts: { anchor: string; entries: ChainRow[] }[]) {
  const byId = new Map<number, ChainRow>();
  for (const p of parts) for (const r of p.entries) {
    const had = byId.get(r.id);
    if (had && (had.hash !== r.hash || had.action !== r.action || had.at !== r.at)) return { result: { ok: false, checked: 0, unsealed: 0, head: null, firstBad: { id: r.id, reason: "Two of the files disagree about this entry." } } as ChainResult, anchor: GENESIS, rows: 0 };
    byId.set(r.id, r);
  }
  const rows = [...byId.values()].sort((a, b) => a.id - b.id);
  const first = rows[0]?.id;
  const anchor = parts.find((p) => p.entries.some((r) => r.id === first))?.anchor ?? GENESIS;
  return { result: verifyChain(rows, anchor), anchor, rows: rows.length };
}
