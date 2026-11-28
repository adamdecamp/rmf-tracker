import { test } from "node:test";
import assert from "node:assert/strict";
import { encryptArchive, decryptArchive, isEncryptedArchive, unzipAll, passphraseProblem } from "../src/lib/backup-crypto-core.ts";
import { zip } from "../src/lib/zip.ts";

const PASS = "correct horse battery staple 2026";

test("encrypt and decrypt a backup archive", () => {
  const plain = zip([{ name: "rmf-backup-1/rmf.db", data: "database" }, { name: "rmf-backup-1/artifacts/a1", data: Buffer.alloc(5000, 7) }]);
  const enc = encryptArchive(plain, PASS);
  assert.ok(isEncryptedArchive(enc));
  assert.ok(!enc.includes(Buffer.from("database")), "no plaintext in the file");
  assert.ok(!isEncryptedArchive(plain));
  assert.deepEqual(decryptArchive(enc, PASS), plain);
  assert.notDeepEqual(encryptArchive(plain, PASS), enc, "fresh salt and IV each time");
  assert.throws(() => decryptArchive(enc, "wrong passphrase entirely"), /Wrong passphrase/);
  const bad = Buffer.from(enc); bad[bad.length - 1] ^= 1;
  assert.throws(() => decryptArchive(bad, PASS), /altered/);
  const hdr = Buffer.from(enc); hdr[8] ^= 1;
  assert.throws(() => decryptArchive(hdr, PASS), /Wrong passphrase|altered|Unsupported/, "header is authenticated");
});

test("unzip with full paths, refusing unsafe ones", () => {
  const files = unzipAll(zip([{ name: "b/rmf.db", data: "x" }, { name: "b/pki/trust/a.pem", data: "y" }]));
  assert.deepEqual(files.map((f) => [f.name, f.data.toString()]), [["b/rmf.db", "x"], ["b/pki/trust/a.pem", "y"]]);
  assert.throws(() => unzipAll(zip([{ name: "../evil", data: "x" }])), /Unsafe path/);
  assert.throws(() => unzipAll(zip([{ name: "C:/evil", data: "x" }])), /Unsafe path/);
});

test("passphrase rules", () => {
  assert.match(passphraseProblem("short")!, /15 characters/);
  assert.equal(passphraseProblem(PASS), null);
});

test("retention groups folders, encrypted archives and sidecars", async () => {
  const { toPrune, backupBase } = await import("../src/lib/backup-core.ts");
  assert.equal(backupBase("rmf-backup-20261128-020000.rmfbak"), "rmf-backup-20261128-020000");
  assert.equal(backupBase("rmf-backup-20261128-020000.json"), "rmf-backup-20261128-020000");
  assert.equal(backupBase("notes.txt"), null);
  const names = ["rmf-backup-20261126-020000", "rmf-backup-20261127-020000.rmfbak", "rmf-backup-20261127-020000.json", "rmf-backup-20261128-020000.rmfbak", "rmf-backup-20261128-020000.json", "keep-me.txt"];
  assert.deepEqual(toPrune(names, 1), ["rmf-backup-20261127-020000.rmfbak", "rmf-backup-20261127-020000.json", "rmf-backup-20261126-020000"]);
});
