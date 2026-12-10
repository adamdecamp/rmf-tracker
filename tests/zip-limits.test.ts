// ZIP readers check their limits on the sizes the central directory records, so an entry must not expand past its
// recorded size: otherwise a small upload that understates its sizes (a ZIP bomb) would inflate to gigabytes.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { zip } from "../src/lib/zip.ts";
import { unzipEntries } from "../src/lib/stig-core.ts";
import { unzipAll } from "../src/lib/backup-crypto-core.ts";

/** A ZIP whose central directory records `told` bytes for its first entry instead of the real size. */
function understated(name: string, data: Buffer, told: number) {
  const z = zip([{ name, data }]);
  const cd = z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  z.writeUInt32LE(told, cd + 24);
  z.writeUInt32LE(told, cd + 20); // and a matching compressed size, so the ratio looks harmless
  return z;
}

test("an entry that expands past its recorded size is refused", () => {
  const big = Buffer.alloc(8 * 1024 * 1024, 0x41); // compresses to a few KB
  const z = zip([{ name: "a.ckl", data: big }]), real = z.readUInt32LE(z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 20);
  const bomb = understated("a.ckl", big, real);
  assert.throws(() => unzipEntries(bomb, /\.ckl$/), /expands beyond its recorded size/);
  assert.throws(() => unzipEntries(bomb, /./, 1024 * 1024 * 1024), /expands beyond its recorded size/);
  assert.throws(() => unzipAll(understated("b/rmf.db", big, real)), /expands beyond its recorded size/);
});

test("an entry smaller than its recorded size is refused too", () => {
  const z = zip([{ name: "a.ckl", data: "<CHECKLIST/>" }]);
  z.writeUInt32LE(30, z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24);
  assert.throws(() => unzipEntries(z, /./), /doesn't match its recorded size/);
});

test("honest archives still read, including empty entries", () => {
  const z = zip([{ name: "x/a.ckl", data: "<CHECKLIST/>" }, { name: "empty.txt", data: "" }, { name: "big.cklb", data: crypto.randomBytes(3 * 1024 * 1024) }]);
  const out = unzipEntries(z, /./);
  assert.deepEqual(out.map((e) => [e.name, e.data.length]), [["a.ckl", 12], ["empty.txt", 0], ["big.cklb", 3 * 1024 * 1024]]);
  assert.deepEqual(unzipAll(z).map((e) => e.name), ["x/a.ckl", "empty.txt", "big.cklb"]);
});
