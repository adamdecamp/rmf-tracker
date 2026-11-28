// Restore an RMF Tracker backup folder into the data folder. Stop the server first.
// Usage: pnpm restore <backup folder> [--yes]
//   Verifies every file against the backup's manifest. Without --yes it only verifies.
//   With --yes it moves the current data folder aside (nothing is deleted) and copies the backup in.
// A downloaded .zip must be unzipped first (Expand-Archive on Windows, unzip elsewhere).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { verifyBackup } = await import(pathToFileURL(path.join(root, "src", "lib", "backup-core.ts")).href);

const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith("--"));
const yes = args.includes("--yes");
if (!src) { console.error("Usage: pnpm restore <backup folder> [--yes]"); process.exit(2); }
const dir = path.resolve(src);
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
  console.error(`${dir} is not a folder.${/\.zip$/i.test(dir) ? " Unzip the downloaded backup first, then pass the rmf-backup-... folder inside it." : ""}`);
  process.exit(2);
}

const { manifest, problems } = verifyBackup(dir);
if (problems.length) {
  console.error(`Backup does NOT verify (${problems.length} problem(s)):`);
  for (const p of problems.slice(0, 30)) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`Backup verified: ${manifest.files.length} file(s), created ${manifest.created_at}, schema ${manifest.schema_version ?? "?"}, app ${manifest.app_version ?? "?"}.`);
if (!yes) { console.log("Nothing changed. Run again with --yes to restore it (stop the server first)."); process.exit(0); }

const data = path.resolve(process.env.RMF_DATA_DIR ?? path.join(root, "data", "runtime"));
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
if (fs.existsSync(data)) {
  const aside = `${data}.before-restore-${stamp}`;
  fs.renameSync(data, aside);
  console.log(`Current data moved to ${aside}`);
  // Keep the backups folder in place if it lived inside the data folder.
  const oldBackups = path.join(aside, "backups");
  if (fs.existsSync(oldBackups)) { fs.mkdirSync(data, { recursive: true }); fs.renameSync(oldBackups, path.join(data, "backups")); }
}
fs.mkdirSync(data, { recursive: true });
for (const f of manifest.files) {
  const to = path.join(data, f.path);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(dir, f.path), to);
}
console.log(`Restored into ${data}. Start the server; any newer schema migrations run on start.`);
