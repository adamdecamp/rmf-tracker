// Backups of the runtime data folder: what to include, the manifest, verification and retention. Pure except for
// the filesystem walk helpers, which take paths so they can run in tests and in the restore script.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const BACKUP_FORMAT = "rmf-tracker-backup/1";
export type BackupEntry = { path: string; bytes: number; sha256: string };
export type BackupManifest = { format: string; created_at: string; schema_version: string | null; app_version: string | null; files: BackupEntry[] };

/** Relative paths (forward slashes) under the data folder that belong in a backup. The database is snapshotted separately. */
export function includePath(rel: string) {
  const p = rel.replace(/\\/g, "/");
  if (/^(rmf\.db|rmf\.db-wal|rmf\.db-shm|rmf\.db-journal)$/.test(p)) return false;
  if (/^(backups|test-pki|tmp)(\/|$)/.test(p)) return false;
  return /^(artifacts|pki|audit-archive)\//.test(p) || /^(cci-map|zt-overlays)\.json$/.test(p);
}

/** Every file under `root`, as relative forward-slash paths. */
export function walk(root: string, dir = ""): string[] {
  const out: string[] = [];
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return out;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(root, rel));
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

export const sha256File = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

export function manifestFor(root: string, rels: string[], meta: { schema_version: string | null; app_version: string | null; created_at?: string }): BackupManifest {
  return {
    format: BACKUP_FORMAT, created_at: meta.created_at ?? new Date().toISOString(), schema_version: meta.schema_version, app_version: meta.app_version,
    files: rels.sort().map((p) => { const f = path.join(root, p); return { path: p, bytes: fs.statSync(f).size, sha256: sha256File(f) }; }),
  };
}

export const sumsText = (m: BackupManifest) => m.files.map((f) => `${f.sha256}  ${f.path}`).join("\n") + "\n";

/** Check a backup folder against its manifest. Returns problems; empty means every file is present and unchanged. */
export function verifyBackup(dir: string): { manifest: BackupManifest | null; problems: string[] } {
  const mf = path.join(dir, "manifest.json");
  if (!fs.existsSync(mf)) return { manifest: null, problems: ["manifest.json is missing: this is not an RMF Tracker backup folder (unzip a downloaded backup first)."] };
  let m: BackupManifest;
  try { m = JSON.parse(fs.readFileSync(mf, "utf8")); } catch { return { manifest: null, problems: ["manifest.json is not valid JSON."] }; }
  if (m.format !== BACKUP_FORMAT) return { manifest: m, problems: [`Unknown backup format "${m.format}".`] };
  const problems: string[] = [];
  if (!m.files.some((f) => f.path === "rmf.db")) problems.push("The backup has no database (rmf.db).");
  for (const f of m.files) {
    if (f.path.includes("..") || path.isAbsolute(f.path)) { problems.push(`Unsafe path in manifest: ${f.path}`); continue; }
    const p = path.join(dir, f.path);
    if (!fs.existsSync(p)) { problems.push(`Missing: ${f.path}`); continue; }
    if (sha256File(p) !== f.sha256) problems.push(`Changed since the backup was made: ${f.path}`);
  }
  return { manifest: m, problems };
}

export const BACKUP_DIR_RE = /^rmf-backup-(\d{8}-\d{6})$/;
/** The backup a directory entry belongs to: a plain folder, an encrypted .rmfbak, or its .json sidecar. */
export const backupBase = (name: string) => name.match(/^(rmf-backup-\d{8}-\d{6})(\.rmfbak|\.json)?$/)?.[1] ?? null;
export const backupName = (d: Date) => `rmf-backup-${d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}`;

/** Entries to delete so that only the newest `keep` backups remain (folders, encrypted archives and sidecars). Others are never touched. */
export function toPrune(names: string[], keep: number): string[] {
  const bases = [...new Set(names.map(backupBase).filter((b): b is string => !!b))].sort().reverse();
  const drop = new Set(bases.slice(Math.max(1, keep)));
  return names.filter((n) => { const b = backupBase(n); return !!b && drop.has(b); }).sort().reverse();
}
