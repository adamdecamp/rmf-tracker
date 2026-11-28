import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { includePath, walk, manifestFor, sumsText, verifyBackup, toPrune, backupName } from "../src/lib/backup-core.ts";

test("what goes into a backup", () => {
  assert.deepEqual(["rmf.db", "rmf.db-wal", "artifacts/ab12.bin", "pki/trust/dod.pem", "pki/crls/x.crl", "cci-map.json", "zt-overlays.json", "test-pki/ca.key", "backups/rmf-backup-1/rmf.db", "other.txt"].filter(includePath),
    ["artifacts/ab12.bin", "pki/trust/dod.pem", "pki/crls/x.crl", "cci-map.json", "zt-overlays.json"]);
});

test("manifest, verification and tamper detection", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-bk-"));
  try {
    fs.mkdirSync(path.join(dir, "artifacts"));
    fs.writeFileSync(path.join(dir, "rmf.db"), "db");
    fs.writeFileSync(path.join(dir, "artifacts", "a1"), "evidence");
    const m = manifestFor(dir, walk(dir), { schema_version: "16", app_version: "0.1.0", created_at: "2026-11-28T00:00:00Z" });
    assert.deepEqual(m.files.map((f) => [f.path, f.bytes]), [["artifacts/a1", 8], ["rmf.db", 2]]);
    assert.match(sumsText(m), /^[0-9a-f]{64} {2}artifacts\/a1\n[0-9a-f]{64} {2}rmf\.db\n$/);
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(m));
    assert.deepEqual(verifyBackup(dir).problems, []);
    fs.writeFileSync(path.join(dir, "artifacts", "a1"), "evidenCe");
    fs.rmSync(path.join(dir, "rmf.db"));
    assert.deepEqual(verifyBackup(dir).problems, ["Changed since the backup was made: artifacts/a1", "Missing: rmf.db"]);
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ ...m, files: [...m.files, { path: "../etc/passwd", bytes: 1, sha256: "x" }] }));
    assert.match(verifyBackup(dir).problems.join(" "), /Unsafe path/);
    assert.match(verifyBackup(path.join(dir, "artifacts")).problems[0], /manifest\.json is missing/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("names and retention", () => {
  assert.equal(backupName(new Date("2026-11-28T09:05:07Z")), "rmf-backup-20261128-090507");
  const names = ["rmf-backup-20261126-020000", "rmf-backup-20261128-020000", "rmf-backup-20261127-020000", "notes", "rmf-backup-old"];
  assert.deepEqual(toPrune(names, 2), ["rmf-backup-20261126-020000"]);
  assert.deepEqual(toPrune(names, 0), ["rmf-backup-20261127-020000", "rmf-backup-20261126-020000"], "always keeps the newest one");
});
