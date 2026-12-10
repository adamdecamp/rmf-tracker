// Encrypted backup archives (CP-9(8)): a ZIP sealed with AES-256-GCM under a key derived from a passphrase with scrypt.
// Format: "RMFBAK1\0" | scrypt N (u32 LE) | r (u8) | p (u8) | salt (16) | iv (12) | tag (16) | ciphertext. Pure.
import crypto from "node:crypto";
import zlib from "node:zlib";
import buffer from "node:buffer";

const MAGIC = Buffer.from("RMFBAK1\0", "latin1");
export const ENC_EXT = ".rmfbak";
const KDF = { N: 1 << 15, r: 8, p: 1 };

const key = (pass: string, salt: Buffer, N: number, r: number, p: number) => crypto.scryptSync(pass.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 256 * N * r });

export function passphraseProblem(p: string | undefined) {
  if (!p) return "No passphrase.";
  if (p.length < 15) return "The backup passphrase must be at least 15 characters.";
  return null;
}

export function encryptArchive(plain: Buffer, pass: string): Buffer {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const head = Buffer.alloc(MAGIC.length + 6);
  MAGIC.copy(head, 0);
  head.writeUInt32LE(KDF.N, MAGIC.length); head.writeUInt8(KDF.r, MAGIC.length + 4); head.writeUInt8(KDF.p, MAGIC.length + 5);
  const c = crypto.createCipheriv("aes-256-gcm", key(pass, salt, KDF.N, KDF.r, KDF.p), iv);
  c.setAAD(head);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([head, salt, iv, c.getAuthTag(), body]);
}

export const isEncryptedArchive = (b: Buffer) => b.length > MAGIC.length && b.subarray(0, MAGIC.length).equals(MAGIC);

export function decryptArchive(enc: Buffer, pass: string): Buffer {
  if (!isEncryptedArchive(enc)) throw new Error("Not an encrypted RAMP backup.");
  const o = MAGIC.length;
  const N = enc.readUInt32LE(o), r = enc.readUInt8(o + 4), p = enc.readUInt8(o + 5);
  if (N < 1 << 10 || N > 1 << 20 || (N & (N - 1)) !== 0 || r < 1 || r > 32 || p < 1 || p > 16) throw new Error("Unsupported key derivation settings in the backup header: the file is damaged or was altered.");
  const head = enc.subarray(0, o + 6), salt = enc.subarray(o + 6, o + 22), iv = enc.subarray(o + 22, o + 34), tag = enc.subarray(o + 34, o + 50);
  const d = crypto.createDecipheriv("aes-256-gcm", key(pass, salt, N, r, p), iv);
  d.setAAD(head); d.setAuthTag(tag);
  try { return Buffer.concat([d.update(enc.subarray(o + 50)), d.final()]); }
  catch { throw new Error("Wrong passphrase, or the backup file was altered."); }
}

/** Every entry of a ZIP with its full path (stored or deflated). Rejects absolute and parent-relative paths. */
export function unzipAll(zip: Buffer, maxTotal = 4 * 1024 * 1024 * 1024): { name: string; data: Buffer }[] {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("Not a ZIP file.");
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16), total = 0;
  const out: { name: string; data: Buffer }[] = [];
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt ZIP central directory.");
    const method = zip.readUInt16LE(p + 10), csize = zip.readUInt32LE(p + 20), usize = zip.readUInt32LE(p + 24);
    const nlen = zip.readUInt16LE(p + 28), elen = zip.readUInt16LE(p + 30), clen = zip.readUInt16LE(p + 32), local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    if (name.endsWith("/")) continue;
    if (name.startsWith("/") || /^[a-z]:/i.test(name) || name.split(/[\\/]/).includes("..")) throw new Error(`Unsafe path in archive: ${name}`);
    const tooBig = () => new Error("The archive expands beyond the safety limit.");
    if (total + usize > maxTotal) throw tooBig();
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + csize);
    // The sizes in the directory are the sender's word: cap what is actually inflated.
    let data: Buffer;
    try { data = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, Math.min(maxTotal - total, buffer.constants.MAX_LENGTH)) }) : (() => { throw new Error(`${name} uses an unsupported compression method.`); })(); }
    catch (e) { if (e instanceof RangeError || (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw tooBig(); throw e; }
    total += data.length;
    if (total > maxTotal) throw tooBig();
    out.push({ name, data });
  }
  return out;
}
