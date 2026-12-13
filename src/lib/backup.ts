import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP_ROOT, DATA_DIR, db, getSetting, run, setSetting } from "./db";
import { audit, type User } from "./auth";
import { zip } from "./zip";
import { runDue, FREQUENCIES, type Frequency } from "./reminder-core";
import { includePath, walk, manifestFor, sumsText, verifyBackup, toPrune, backupName, BACKUP_DIR_RE, sha256File, type BackupManifest } from "./backup-core";
import { encryptArchive, decryptArchive, passphraseProblem, ENC_EXT } from "./backup-crypto-core";
export * from "./backup-core";

export const DEFAULT_BACKUP_DIR = path.join(DATA_DIR, "backups");
export const MAX_DOWNLOAD_BYTES = 1500 * 1024 * 1024;

/** The backup passphrase comes only from the environment (RMF_BACKUP_PASSPHRASE); it is never stored. */
export function encryption() {
  const p = process.env.RMF_BACKUP_PASSPHRASE;
  if (!p) return { on: false as const, problem: null };
  const problem = passphraseProblem(p);
  return problem ? { on: false as const, problem } : { on: true as const, problem: null };
}

export function backupSettings() {
  const f = getSetting("backup_frequency") as Frequency;
  const keep = Number(getSetting("backup_keep"));
  const hour = Number(getSetting("backup_hour"));
  return {
    dir: getSetting("backup_dir") || DEFAULT_BACKUP_DIR,
    frequency: FREQUENCIES.includes(f) ? f : ("Off" as Frequency),
    hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 2,
    keep: Number.isInteger(keep) && keep >= 1 && keep <= 365 ? keep : 14,
    lastRun: getSetting("backup_last_run") || null,
    lastResult: getSetting("backup_last_result") || null,
  };
}

const appVersion = () => { try { return JSON.parse(fs.readFileSync(path.join(APP_ROOT, "package.json"), "utf8")).version ?? null; } catch { return null; } };

/** Write a verified plain backup folder under `root`: database snapshot, evidence, PKI and dataset overrides, manifest and SHA256SUMS. */
function writeFolder(root: string, name: string): { dir: string; manifest: BackupManifest; bytes: number } {
  const dir = path.join(root, name);
  if (fs.existsSync(dir)) throw new Error("A backup was made less than a second ago; try again.");
  fs.mkdirSync(dir, { recursive: true });
  try {
    // VACUUM INTO writes a consistent copy even while the app is running (WAL mode).
    db().prepare("VACUUM INTO ?").run(path.join(dir, "rmf.db"));
    const files = walk(DATA_DIR).filter(includePath);
    for (const rel of files) {
      const to = path.join(dir, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(DATA_DIR, rel), to);
    }
    const manifest = manifestFor(dir, ["rmf.db", ...files], { schema_version: getSetting("schema_version") ?? null, app_version: appVersion() });
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
    fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), sumsText(manifest));
    const v = verifyBackup(dir);
    if (v.problems.length) throw new Error(`The backup did not verify: ${v.problems[0]}`);
    return { dir, manifest, bytes: manifest.files.reduce((a, f) => a + f.bytes, 0) };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** ZIP of a backup folder, entries under the folder's name. */
function zipFolder(dir: string, manifest: BackupManifest) {
  const name = path.basename(dir);
  return zip([...manifest.files.map((f) => f.path), "manifest.json", "SHA256SUMS.txt"].map((f) => ({ name: `${name}/${f}`, data: fs.readFileSync(path.join(dir, f)) })));
}

export type BackupResult = { path: string; name: string; manifest: BackupManifest; bytes: number; encrypted: boolean };

/**
 * Create a backup under `root`. With a backup passphrase set, the backup is a single encrypted archive (.rmfbak, AES-256-GCM)
 * plus a small plaintext .json sidecar with its date, counts and SHA-256; the archive is decrypted again to prove it opens.
 * Without one, it is a plain folder.
 */
export function createBackup(root: string): BackupResult {
  const enc = encryption();
  if (enc.problem) throw new Error(`RMF_BACKUP_PASSPHRASE is set but not usable: ${enc.problem}`);
  const resolved = path.resolve(root);
  fs.mkdirSync(resolved, { recursive: true });
  const name = backupName(new Date());
  if (!enc.on) { const r = writeFolder(resolved, name); return { path: r.dir, name, manifest: r.manifest, bytes: r.bytes, encrypted: false }; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-bk-"));
  try {
    const r = writeFolder(tmp, name);
    const plain = zipFolder(r.dir, r.manifest);
    const sealed = encryptArchive(plain, process.env.RMF_BACKUP_PASSPHRASE!);
    const out = path.join(resolved, name + ENC_EXT);
    if (fs.existsSync(out)) throw new Error("A backup was made less than a second ago; try again.");
    fs.writeFileSync(out, sealed);
    const reopened = decryptArchive(fs.readFileSync(out), process.env.RMF_BACKUP_PASSPHRASE!);
    if (!reopened.equals(plain)) { fs.rmSync(out, { force: true }); throw new Error("The encrypted backup did not decrypt to the same contents."); }
    fs.writeFileSync(path.join(resolved, `${name}.json`), JSON.stringify({ format: "rmf-tracker-backup-sidecar/1", name, encrypted: true, created_at: r.manifest.created_at,
      schema_version: r.manifest.schema_version, app_version: r.manifest.app_version, files: r.manifest.files.length, bytes: r.bytes,
      archive_sha256: crypto.createHash("sha256").update(sealed).digest("hex") }, null, 2));
    return { path: out, name, manifest: r.manifest, bytes: r.bytes, encrypted: true };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Backups in the configured directory (plain folders and encrypted archives), newest first. */
export function listBackups(root = backupSettings().dir) {
  if (!fs.existsSync(root)) return [];
  const out: { name: string; created: string | null; files: number; bytes: number; schema: string | null; encrypted: boolean }[] = [];
  for (const n of fs.readdirSync(root)) {
    try {
      if (BACKUP_DIR_RE.test(n) && fs.statSync(path.join(root, n)).isDirectory()) {
        const m = JSON.parse(fs.readFileSync(path.join(root, n, "manifest.json"), "utf8")) as BackupManifest;
        out.push({ name: n, created: m.created_at, files: m.files.length, bytes: m.files.reduce((a, f) => a + f.bytes, 0), schema: m.schema_version, encrypted: false });
      } else if (n.endsWith(ENC_EXT) && BACKUP_DIR_RE.test(n.slice(0, -ENC_EXT.length))) {
        const side = path.join(root, n.slice(0, -ENC_EXT.length) + ".json");
        const m = fs.existsSync(side) ? JSON.parse(fs.readFileSync(side, "utf8")) : {};
        out.push({ name: n, created: m.created_at ?? null, files: m.files ?? 0, bytes: m.bytes ?? 0, schema: m.schema_version ?? null, encrypted: true });
      }
    } catch { out.push({ name: n, created: null, files: 0, bytes: 0, schema: null, encrypted: n.endsWith(ENC_EXT) }); }
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

export function pruneBackups(root: string, keep: number) {
  const gone = toPrune(fs.existsSync(root) ? fs.readdirSync(root) : [], keep);
  for (const n of gone) fs.rmSync(path.join(root, n), { recursive: true, force: true });
  return gone;
}

/** Run a backup to the configured folder, prune old ones, and record the result. */
export function runBackup(trigger: "Scheduled" | "Manual", u: User | null) {
  const cfg = backupSettings();
  try {
    const r = createBackup(cfg.dir);
    const pruned = pruneBackups(cfg.dir, cfg.keep);
    const msg = `${path.basename(r.path)}${r.encrypted ? " (encrypted)" : ""}: ${r.manifest.files.length} file(s), ${(r.bytes / 1048576).toFixed(1)} MB${pruned.length ? `; removed ${new Set(pruned.map((p) => p.replace(/\.(rmfbak|json)$/, ""))).size} older` : ""}`;
    setSetting("backup_last_result", `OK ${new Date().toISOString().slice(0, 16)} ${msg}`);
    audit(u, `Backup created (${trigger.toLowerCase()})`, { details: { path: r.path, encrypted: r.encrypted, files: r.manifest.files.length, bytes: r.bytes, pruned } });
    return msg;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    setSetting("backup_last_result", `FAILED ${new Date().toISOString().slice(0, 16)} ${m}`);
    audit(u, `Backup failed (${trigger.toLowerCase()})`, { details: { error: m } });
    throw e;
  }
}

/** A fresh backup for download: the encrypted archive when a passphrase is set, else a ZIP. The temporary copy is removed. */
export function backupDownload(): { filename: string; data: Buffer; encrypted: boolean } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-dl-"));
  try {
    const r = createBackup(tmp);
    if (r.bytes > MAX_DOWNLOAD_BYTES) throw new Error("The backup is larger than 1.5 GB; use scheduled backups to a server folder instead.");
    if (r.encrypted) return { filename: path.basename(r.path), data: fs.readFileSync(r.path), encrypted: true };
    return { filename: `${r.name}.zip`, data: zipFolder(r.path, r.manifest), encrypted: false };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/* ---------- scheduler ---------- */

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function tick() {
  try {
    const cfg = backupSettings();
    const now = new Date();
    if (!runDue(cfg.frequency, cfg.hour, now, cfg.lastRun)) return;
    const day = localDay(now);
    run("INSERT INTO settings(key, value) VALUES ('backup_last_run', '') ON CONFLICT DO NOTHING");
    if (!Number(run("UPDATE settings SET value = ? WHERE key = 'backup_last_run' AND value <> ?", day, day).changes)) return;
    runBackup("Scheduled", null);
  } catch (e) {
    console.error("[backup]", e instanceof Error ? e.message : e);
  }
}

type G = typeof globalThis & { __rmfBackupTimer?: NodeJS.Timeout };
export function ensureBackupScheduler() {
  const g = globalThis as G;
  if (g.__rmfBackupTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfBackupTimer = setInterval(tick, 10 * 60_000);
  g.__rmfBackupTimer.unref?.();
  setTimeout(tick, 45_000).unref?.();
}

export { sha256File };
