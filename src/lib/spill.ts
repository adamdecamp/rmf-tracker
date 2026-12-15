import "server-only";
import crypto from "node:crypto";
import { all, db, tx } from "./db";
import { audit, type User } from "./auth";
import { handlingSettings, parseLines } from "./handling";
import { listBackups } from "./backup";
import { PLACES, rowHits, redactStatement, type Match } from "./spill-core";
export * from "./spill-core";

export type PlaceResult = { key: string; label: string; note?: string | undefined; redactable: boolean; total: number; matches: Match[]; error?: string };
export type Sweep = { id: string; userId: number; mode: "configured" | "custom"; terms: number; at: string; total: number; places: PlaceResult[] };

/** Search every place for the terms. Results hold record links and term positions, never content. */
function sweep(words: string[]): { total: number; places: PlaceResult[] } {
  const places: PlaceResult[] = [];
  for (const p of PLACES) {
    const r: PlaceResult = { key: p.key, label: p.label, note: p.note, redactable: !!p.redact, total: 0, matches: [] };
    try {
      for (const row of all<Record<string, unknown>>(p.select)) {
        const hits = rowHits(row, p.search, words);
        if (!hits.length) continue;
        r.total++;
        if (r.matches.length < 500) r.matches.push({ place: p.key, id: Number(row.id), hits, link: p.link?.(row) ?? null });
      }
    } catch (e) { r.error = e instanceof Error ? e.message : String(e); }
    places.push(r);
  }
  return { total: places.reduce((a, p) => a + p.total, 0), places };
}

// Results and one-off terms stay in server memory only (never in a URL, a page or the log) and expire after 15 minutes.
type Entry = Sweep & { words: string[] };
type G = typeof globalThis & { __rmfSpill?: Map<string, Entry> };
const cache = () => ((globalThis as G).__rmfSpill ??= new Map());
const TTL = 15 * 60_000;
function prune() { const now = Date.now(); for (const [k, v] of cache()) if (now - Date.parse(v.at) > TTL) cache().delete(k); }

/** Search stored data for the configured spillage indicators, or for terms given just for this search. */
export function startSweep(u: User, mode: "configured" | "custom", customText: string) {
  if (!u.is_admin) throw new Error("Only an administrator can search stored data for spillage.");
  const words = mode === "configured" ? handlingSettings().indicators : parseLines(customText);
  if (!words.length) throw new Error(mode === "configured" ? "No spillage indicators are set. Add them under Handling boundary, or search for specific terms." : "Enter at least one term.");
  prune();
  const r = sweep(words);
  const id = crypto.randomBytes(12).toString("hex");
  cache().set(id, { id, userId: u.id, mode, terms: words.length, at: new Date().toISOString(), words, ...r });
  // The terms themselves are not logged: they may be sensitive.
  audit(u, "Searched stored data for spillage", { details: { mode, terms: words.length, matches: r.total, places: r.places.filter((p) => p.total).map((p) => `${p.key}:${p.total}`) } });
  return id;
}

/** A search the same administrator ran in the last 15 minutes, without its terms. */
export function sweepResult(u: User, id: string): Sweep | null {
  prune();
  const e = cache().get(id);
  if (!e || e.userId !== u.id) return null;
  const { words: _w, ...rest } = e;
  void _w;
  return rest;
}

/**
 * Overwrite the matched text in every redactable place (IR-9 eradication). The search is run again with the same terms,
 * so only what still matches is changed. SQLite's secure_delete is on while rewriting, so the old text is overwritten
 * rather than left in free pages, and the write-ahead log is truncated afterwards.
 */
export function redactSweep(u: User, id: string, confirm: string) {
  if (!u.is_admin) throw new Error("Only an administrator can redact stored data.");
  if (confirm.trim() !== "REDACT") throw new Error("Type REDACT to confirm. Redaction cannot be undone.");
  const e = cache().get(id);
  if (!e || e.userId !== u.id) throw new Error("That search has expired. Search again, then redact.");
  const r = sweep(e.words);
  const changed: Record<string, number> = {}, reportOnly: Record<string, number> = {};
  const conn = db();
  const prev = Number((conn.prepare("PRAGMA secure_delete").get() as Record<string, number>).secure_delete ?? 0);
  conn.exec("PRAGMA secure_delete = ON");
  try {
    tx(() => {
      for (const p of r.places) {
        if (!p.total) continue;
        const place = PLACES.find((x) => x.key === p.key)!;
        if (!place.redact) { reportOnly[p.key] = p.total; continue; }
        // Redact every match, not only the ones listed on the page.
        for (const row of all<Record<string, unknown>>(place.select)) {
          if (!rowHits(row, place.search, e.words).length) continue;
          const st = redactStatement(place, Number(row.id))!;
          conn.prepare(st.sql).run(...st.params);
          changed[p.key] = (changed[p.key] ?? 0) + 1;
        }
      }
    });
  } finally {
    conn.exec(`PRAGMA secure_delete = ${prev ? "ON" : "OFF"}`);
  }
  const ck = conn.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as Record<string, number>;
  cache().delete(id);
  const backups = listBackups();
  const total = Object.values(changed).reduce((a, n) => a + n, 0);
  audit(u, "Redacted spilled text", { details: { mode: e.mode, terms: e.terms, redacted: changed, report_only: reportOnly, wal_truncated: !ck?.busy, backups: backups.length } });
  return { total, changed, reportOnly, walTruncated: !ck?.busy, backups: backups.length, newestBackup: backups[0]?.created ?? null };
}
