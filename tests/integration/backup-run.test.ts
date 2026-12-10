// Backups against a real data directory: what goes in, that the database snapshot opens, encrypted archives and their
// sidecar, retention, and the recorded result when a backup fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { DATA_DIR, getSetting, setSetting } from "../../src/lib/db.ts";
import { user, count } from "./fixtures.ts";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ramp-bk-test-"));
const second = () => new Promise((r) => setTimeout(r, 1100)); // backup names are to the second

test("a plain backup holds the database and evidence, verifies, and leaves earlier backups out", async () => {
  const { createBackup, listBackups, verifyBackup } = await import("../../src/lib/backup.ts");
  delete process.env.RMF_BACKUP_PASSPHRASE;
  const u = user({ name: "bk" });
  fs.mkdirSync(path.join(DATA_DIR, "artifacts"), { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "artifacts", "evidence-1.bin"), "evidence bytes");
  fs.mkdirSync(path.join(DATA_DIR, "backups", "old"), { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "backups", "old", "big.bin"), "an earlier backup");

  const root = tmp();
  const r = createBackup(root);
  assert.equal(r.encrypted, false);
  assert.deepEqual(r.manifest.files.map((f) => f.path).sort(), ["artifacts/evidence-1.bin", "rmf.db"]);
  assert.deepEqual(verifyBackup(r.path).problems, []);
  const snap = new DatabaseSync(path.join(r.path, "rmf.db"), { readOnly: true });
  assert.equal((snap.prepare("SELECT username FROM users WHERE id = ?").get(u.id) as { username: string }).username, u.username, "the snapshot has the data");
  snap.close();
  assert.deepEqual(listBackups(root).map((b) => [b.name, b.files, b.encrypted]), [[r.name, 2, false]]);
});

test("with a passphrase the backup is one encrypted archive that opens, with a sidecar describing it", async () => {
  const { createBackup, listBackups } = await import("../../src/lib/backup.ts");
  const { decryptArchive } = await import("../../src/lib/backup-crypto-core.ts");
  const { unzipEntries } = await import("../../src/lib/stig-core.ts");
  process.env.RMF_BACKUP_PASSPHRASE = "too short";
  assert.throws(() => createBackup(tmp()), /not usable: .*at least 15/);
  process.env.RMF_BACKUP_PASSPHRASE = "correct horse battery staple";
  try {
    const root = tmp();
    const r = createBackup(root);
    assert.equal(r.encrypted, true);
    assert.deepEqual(fs.readdirSync(root).sort(), [`${r.name}.json`, `${r.name}.rmfbak`]);
    const sealed = fs.readFileSync(r.path);
    assert.ok(!sealed.includes(Buffer.from("SQLite format 3")), "nothing readable without the passphrase");
    const side = JSON.parse(fs.readFileSync(path.join(root, `${r.name}.json`), "utf8"));
    assert.equal(side.archive_sha256, crypto.createHash("sha256").update(sealed).digest("hex"));
    assert.equal(side.files, r.manifest.files.length);
    const names = unzipEntries(decryptArchive(sealed, "correct horse battery staple"), /./).map((e) => e.name);
    assert.ok(names.includes("rmf.db") && names.includes("manifest.json"), names.join(", "));
    assert.throws(() => decryptArchive(sealed, "the wrong passphrase entirely"));
    assert.deepEqual(listBackups(root).map((b) => [b.name, b.encrypted, b.files]), [[`${r.name}.rmfbak`, true, r.manifest.files.length]]);
  } finally {
    delete process.env.RMF_BACKUP_PASSPHRASE;
  }
});

test("a run keeps only the newest backups and records the result, or the failure", async () => {
  const { runBackup, listBackups } = await import("../../src/lib/backup.ts");
  const admin = user({ admin: true });
  const root = tmp();
  setSetting("backup_dir", root);
  setSetting("backup_keep", "1");
  runBackup("Manual", admin);
  await second();
  const msg = runBackup("Manual", admin);
  assert.match(msg, /removed 1 older/);
  assert.equal(listBackups(root).length, 1);
  assert.match(getSetting("backup_last_result") ?? "", /^OK /);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Backup created (manual)'"), 2);

  const notADir = path.join(tmp(), "file");
  fs.writeFileSync(notADir, "x");
  setSetting("backup_dir", notADir);
  assert.throws(() => runBackup("Scheduled", null));
  assert.match(getSetting("backup_last_result") ?? "", /^FAILED /);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Backup failed (scheduled)'"), 1);
});
