// Two-factor sign-in with an authenticator app (IA-2(1), IA-2(2), IA-2(8)): time-based one-time passwords per RFC 6238
// (HMAC-SHA1, 6 digits, 30-second steps, the settings every authenticator app accepts), the otpauth:// address the apps
// read from a QR code, and single-use recovery codes. Pure: no database, no request.
import { isOneOf } from "./guards-core.ts";
import crypto from "node:crypto";

export const DIGITS = 6;
export const PERIOD = 30;
/** Steps either side of now that still count, for a phone clock a little off: one step is 30 seconds. */
export const WINDOW = 1;
export const RECOVERY_COUNT = 10;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes base32 as people type it: case, spaces, dashes and padding ignored. Null when it holds anything else. */
export function base32Decode(s: string): Buffer | null {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    const i = B32.indexOf(c);
    if (i < 0) return null;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** A new shared secret: 20 random bytes (160 bits, RFC 4226's recommended length), as base32. */
export const newSecret = () => base32Encode(crypto.randomBytes(20));

/** The HOTP value (RFC 4226) for a counter. */
export function hotp(secret: Buffer, counter: number, digits = DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", secret).update(msg).digest();
  const off = h.readUInt8(h.length - 1) & 15;
  const bin = h.readUInt32BE(off) & 0x7fffffff; // the four bytes at off, top bit cleared (RFC 4226 dynamic truncation)
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const stepAt = (ms: number) => Math.floor(ms / 1000 / PERIOD);

/** Only digits, spaces and dashes, as the apps show them ("123 456"); anything else is not a code. */
export const normalizeCode = (code: string) => (/^[\d\s-]+$/.test(code) ? code.replace(/[\s-]/g, "") : "");

/**
 * Checks a typed code against the secret at time `ms`. Returns the step it matched, or null. A step at or before
 * `lastStep` is refused, so a code seen over someone's shoulder can't be used again once it has signed in (RFC 6238 5.2).
 */
export function verifyTotp(secretB32: string, code: string, ms: number, lastStep: number | null = null): number | null {
  const secret = base32Decode(secretB32);
  const c = normalizeCode(code);
  if (!secret?.length || c.length !== DIGITS) return null;
  const now = stepAt(ms);
  let hit: number | null = null;
  // Every candidate is computed and compared in constant time, so timing doesn't say which step matched.
  for (let s = now - WINDOW; s <= now + WINDOW; s++) {
    const ok = crypto.timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(c));
    if (ok && hit === null && (lastStep === null || s > lastStep)) hit = s;
  }
  return hit;
}

/**
 * The otpauth:// address an authenticator app reads from the QR code (Key Uri Format). The label is
 * "Issuer:username" so the app lists the account under the organization's name.
 */
export function otpauthUri(issuer: string, account: string, secretB32: string): string {
  const iss = issuer.trim().slice(0, 60) || "RAMP";
  const label = encodeURIComponent(`${iss}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(iss)}&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD}`;
}

/** The secret in groups of four, for typing into an app that has no camera. */
export const groupSecret = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

// Recovery codes: 10 characters from an alphabet with no look-alikes (no 0/O, 1/I/L), shown as xxxxx-xxxxx.
const RC = "abcdefghjkmnpqrstuvwxyz23456789";
export function newRecoveryCodes(n = RECOVERY_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < n; i++) {
    let s = "";
    for (const b of crypto.randomBytes(10)) s += RC[b % RC.length];
    codes.push(`${s.slice(0, 5)}-${s.slice(5)}`);
  }
  return codes;
}
/** A recovery code as stored: lower case without the dash or spaces, then hashed. */
export const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[\s-]/g, "");
export const recoveryHash = (code: string) => crypto.createHash("sha256").update("rmf-recovery:" + normalizeRecovery(code)).digest("hex");
/** Looks like a recovery code (so the verify form can take either kind in one box). */
export const isRecoveryShape = (code: string) => /^[a-z0-9]{10}$/i.test(code.replace(/[\s-]/g, "")) && !/^\d+$/.test(code.replace(/[\s-]/g, ""));

/** Who must use two-factor sign-in for password sign-ins, set by administrators. */
export const MFA_POLICIES = ["optional", "admins", "all"] as const;
export type MfaPolicy = (typeof MFA_POLICIES)[number];
export const mfaPolicyOf = (v: string | null | undefined): MfaPolicy => (isOneOf(MFA_POLICIES, v ?? "") ? (v as MfaPolicy) : "optional");
export const MFA_POLICY_LABEL: Record<MfaPolicy, string> = {
  optional: "Optional: anyone may turn it on for their own account",
  admins: "Required for administrators and external assessors",
  all: "Required for every password or directory sign-in",
};
/** Whether this account must have two-factor sign-in before a password (or directory password) sign-in completes. */
export const mfaRequiredFor = (policy: MfaPolicy, u: { is_admin: number; external_org?: string | null }) =>
  policy === "all" || (policy === "admins" && (!!u.is_admin || !!u.external_org));
