import "server-only";
import { all, get, run, tx } from "./db";
import type { Notice } from "./iavm-core";
export * from "./iavm-core";

/** Loaded IAVM notices by IAV number. Cached per request burst; the table is small. */
export const iavmNotices = () => new Map(all<Notice>("SELECT iav, title, released, compliance FROM iavm_notices").map((n) => [n.iav, n]));

export const iavmStatus = () => get<{ n: number; latest: string | null; source: string | null; imported: string | null }>(
  "SELECT COUNT(*) AS n, MAX(released) AS latest, (SELECT source FROM iavm_notices ORDER BY imported_at DESC LIMIT 1) AS source, MAX(imported_at) AS imported FROM iavm_notices")!;

/** Add or update notices (by IAV number); returns counts. */
export function saveNotices(list: Notice[], source: string) {
  let added = 0, updated = 0;
  tx(() => {
    for (const n of list) {
      const had = get("SELECT 1 AS x FROM iavm_notices WHERE iav = ?", n.iav);
      run("INSERT INTO iavm_notices(iav, title, released, compliance, source) VALUES (?,?,?,?,?) ON CONFLICT(iav) DO UPDATE SET title = excluded.title, released = excluded.released, compliance = excluded.compliance, source = excluded.source, imported_at = datetime('now')",
        n.iav, n.title, n.released, n.compliance, source);
      if (had) updated++; else added++;
    }
  });
  return { added, updated };
}
