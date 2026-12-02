// Watched folders for file connectors: a product's scheduled export lands in a folder (often a share inside the
// enclave) and the connector imports each new file on its schedule. Pure checks; the server module reads the folder.
//
// The folder must sit under RMF_IMPORT_ROOT, which only the server administrator sets: an application administrator
// can't point a connector at an arbitrary path on the server. Files are read, never moved or deleted, and each is
// imported once (by its SHA-256), so a folder can be kept as the export history.

import path from "node:path";

export const WATCH_MAX_BYTES = 300 * 1024 * 1024;
/** A file must be unchanged this long before it is read, so one still being written isn't taken half-finished. */
export const SETTLE_MS = 60_000;

/** Why a folder can't be watched, or null. `real` is the folder with symbolic links resolved, when it exists. */
export function watchProblem(root: string | undefined, dir: string, real: string | null): string | null {
  if (!root?.trim()) return "Watched folders are off: the server administrator sets RMF_IMPORT_ROOT to the folder they may be under.";
  if (!dir.trim()) return null;
  if (!path.isAbsolute(dir)) return "Give the folder's full path.";
  const r = path.resolve(root), d = path.resolve(dir);
  const inside = (p: string) => p === r || p.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
  if (!inside(d)) return `The folder must be under ${r} (RMF_IMPORT_ROOT).`;
  if (real === null) return "That folder doesn't exist, or the server can't read it.";
  if (!inside(path.resolve(real))) return "That folder leads outside RMF_IMPORT_ROOT through a link.";
  return null;
}

export type DirEntry = { name: string; isFile: boolean; size: number; mtimeMs: number };

/**
 * The files to consider, oldest first: plain files, not hidden or temporary, of an accepted extension, at most
 * 300 MB, and settled (unchanged for a minute). The rest are counted with the reason.
 */
export function pickFiles(entries: DirEntry[], accept: string | undefined, now: number) {
  const exts = (accept ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  const skipped = { other: 0, tooBig: 0, settling: 0 };
  const files = entries.filter((e) => {
    if (!e.isFile || e.name.startsWith(".") || e.name.startsWith("~") || /\.(tmp|part|partial|crdownload)$/i.test(e.name)) return false;
    if (exts.length && !exts.some((x) => e.name.toLowerCase().endsWith(x))) { skipped.other++; return false; }
    if (e.size > WATCH_MAX_BYTES) { skipped.tooBig++; return false; }
    if (now - e.mtimeMs < SETTLE_MS) { skipped.settling++; return false; }
    return true;
  }).sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  return { files, skipped };
}
