// ZIP readers must not trust the sizes an archive declares: a crafted central directory that understates them must
// still stop at the safety limit instead of inflating everything into memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { zip } from "../src/lib/zip.ts";
import { unzipEntries } from "../src/lib/stig-core.ts";
import { unzipAll } from "../src/lib/backup-crypto-core.ts";

/** A ZIP whose central directory claims every entry inflates to 1 byte. */
function lying(files: { name: string; data: Buffer }[]) {
  const z = Buffer.from(zip(files));
  const eocd = z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = z.readUInt32LE(eocd + 16);
  for (let i = 0; i < files.length; i++) { z.writeUInt32LE(1, p + 24); p += 46 + z.readUInt16LE(p + 28) + z.readUInt16LE(p + 30) + z.readUInt16LE(p + 32); }
  return z;
}

const MB = 1024 * 1024;
const files = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.ckl`, data: crypto.randomBytes(900 * 1024) }));

test("unzipEntries caps what it actually inflates, per entry and in all", () => {
  assert.equal(unzipEntries(zip(files.slice(0, 2)), /./, MB).length, 2, "honest archives under the limit still read");
  assert.throws(() => unzipEntries(lying(files), /./, MB), /expands beyond the 4 MB safety limit/);
  assert.throws(() => unzipEntries(lying([{ name: "big.ckl", data: crypto.randomBytes(2 * MB) }]), /./, MB), /exceeds the decompression safety limit/);
});

test("unzipAll caps what it actually inflates", () => {
  assert.equal(unzipAll(zip(files.slice(0, 2)), 4 * MB).length, 2);
  assert.throws(() => unzipAll(lying(files), 4 * MB), /expands beyond the safety limit/);
});
