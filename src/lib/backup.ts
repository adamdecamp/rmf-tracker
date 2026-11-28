import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP_ROOT, DATA_DIR, db, getSetting, run, setSetting } from "./db";
import { audit, type User } from "./auth";
import { zip } from "./zip";
import { runDue, FREQUENCIES, type Frequency } from "./reminder-core";
import { includePath, walk, manifestFor, sumsText, verifyBackup, toPrune, backupName, BACKUP_DIR_RE, sha256File, type BackupManifest } from "./backup-core";
export * from "./backup-core";

export const DEFAULT_BACKUP_DIR = path.join(DATA_DIR, "backups");
export const MAX_DOWNLOAD_BYTES = 1500 * 1024 * 1024;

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

/** Write a verified backup folder under `root`: a consistent database snapshot, evidence, PKI and dataset overrides, manifest and SHA256SUMS. */
export function createBackup(root: string): { dir: string; manifest: BackupManifest; bytes: number } {
  const resolved = path.resolve(root);
  fs.mkdirSync(resolved, { recursive: true });
  const dir = path.join(resolved, backupName(new Date()));
  if (fs.existsSync(dir)) throw new Error("A backup was made less than a second ago; try again.");
  fs.mkdirSync(dir);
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

/** Backup folders in the configured directory, newest first. */
export function listBackups(root = backupSettings().dir) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((n) => BACKUP_DIR_RE.test(n)).sort().reverse().map((name) => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(root, name, "manifest.json"), "utf8")) as BackupManifest;
      return { name, created: m.created_at, files: m.files.length, bytes: m.files.reduce((a, f) => a + f.bytes, 0), schema: m.schema_version };
    } catch { return { name, created: null, files: 0, bytes: 0, schema: null }; }
  });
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
    const msg = `${path.basename(r.dir)}: ${r.manifest.files.length} file(s), ${(r.bytes / 1048576).toFixed(1)} MB${pruned.length ? `; removed ${pruned.length} older` : ""}`;
    setSetting("backup_last_result", `OK ${new Date().toISOString().slice(0, 16)} ${msg}`);
    audit(u, `Backup created (${trigger.toLowerCase()})`, { details: { dir: r.dir, files: r.manifest.files.length, bytes: r.bytes, pruned } });
    return msg;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    setSetting("backup_last_result", `FAILED ${new Date().toISOString().slice(0, 16)} ${m}`);
    audit(u, `Backup failed (${trigger.toLowerCase()})`, { details: { error: m } });
    throw e;
  }
}

/** A ZIP of a fresh backup for download. The temporary folder is removed afterwards. */
export function backupZip(): { name: string; data: Buffer } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-dl-"));
  try {
    const r = createBackup(tmp);
    if (r.bytes > MAX_DOWNLOAD_BYTES) throw new Error("The backup is larger than 1.5 GB; use scheduled backups to a server folder instead.");
    const name = path.basename(r.dir);
    const files = [...r.manifest.files.map((f) => f.path), "manifest.json", "SHA256SUMS.txt"];
    return { name, data: zip(files.map((f) => ({ name: `${name}/${f}`, data: fs.readFileSync(path.join(r.dir, f)) }))) };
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
    run("INSERT OR IGNORE INTO settings(key, value) VALUES ('backup_last_run', '')");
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
