// Restore an RMF Tracker backup into the data folder. Stop the server first.
// Usage: pnpm restore <backup folder | .zip | .rmfbak> [--yes] [--passphrase-file <file>]
//   Verifies every file against the backup's manifest. Without --yes it only verifies.
//   With --yes it moves the current data folder aside (nothing is deleted) and copies the backup in.
//   Encrypted .rmfbak backups need the passphrase: RMF_BACKUP_PASSPHRASE, or --passphrase-file (never on the command line).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lib = (f) => import(pathToFileURL(path.join(root, "src", "lib", f)).href);
const { verifyBackup } = await lib("backup-core.ts");
const { decryptArchive, isEncryptedArchive, unzipAll } = await lib("backup-crypto-core.ts");

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const pfIndex = args.indexOf("--passphrase-file");
const src = args.find((a, i) => !a.startsWith("--") && (pfIndex < 0 || i !== pfIndex + 1));
const yes = args.includes("--yes");
if (!src) { console.error("Usage: pnpm restore <backup folder | .zip | .rmfbak> [--yes] [--passphrase-file <file>]"); process.exit(2); }
const input = path.resolve(src);
if (!fs.existsSync(input)) { console.error(`${input} does not exist.`); process.exit(2); }

let dir = input, tmp = null;
const fail = (m) => { console.error(m); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); };
if (fs.statSync(input).isFile()) {
  let data = fs.readFileSync(input);
  if (isEncryptedArchive(data)) {
    const pf = flag("--passphrase-file");
    const pass = pf ? fs.readFileSync(pf, "utf8").replace(/\r?\n$/, "") : process.env.RMF_BACKUP_PASSPHRASE;
    if (!pass) fail("This backup is encrypted. Set RMF_BACKUP_PASSPHRASE or pass --passphrase-file <file>.");
    try { data = decryptArchive(data, pass); } catch (e) { fail(e.message); }
    console.log("Decrypted.");
  }
  let entries;
  try { entries = unzipAll(data); } catch (e) { fail(`Cannot read ${path.basename(input)}: ${e.message}`); }
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-restore-"));
  for (const e of entries) { const to = path.join(tmp, e.name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, e.data); }
  const tops = fs.readdirSync(tmp);
  dir = tops.length === 1 && fs.statSync(path.join(tmp, tops[0])).isDirectory() ? path.join(tmp, tops[0]) : tmp;
}

const { manifest, problems } = verifyBackup(dir);
if (problems.length) fail(`Backup does NOT verify (${problems.length} problem(s)):\n${problems.slice(0, 30).map((p) => `  - ${p}`).join("\n")}`);
console.log(`Backup verified: ${manifest.files.length} file(s), created ${manifest.created_at}, schema ${manifest.schema_version ?? "?"}, app ${manifest.app_version ?? "?"}.`);
if (!yes) { console.log("Nothing changed. Run again with --yes to restore it (stop the server first)."); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0); }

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
if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Restored into ${data}. Start the server; any newer schema migrations run on start.`);
