// Two-factor sign-in codes: RFC 6238's published test values, the replay guard, the clock window, recovery codes, and
// who the administrator's policy covers.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base32Decode, base32Encode, hotp, verifyTotp, otpauthUri, newSecret, newRecoveryCodes, normalizeRecovery, recoveryHash,
  isRecoveryShape, normalizeCode, mfaPolicyOf, mfaRequiredFor, groupSecret, stepAt,
} from "../src/lib/totp-core.ts";

const RFC_SECRET = Buffer.from("12345678901234567890"); // RFC 6238 Appendix B, SHA-1
const B32 = base32Encode(RFC_SECRET);

test("base32 round-trips and reads what people type", () => {
  assert.equal(B32, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.deepEqual(base32Decode(B32), RFC_SECRET);
  assert.deepEqual(base32Decode("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq===="), RFC_SECRET);
  assert.equal(base32Decode("GEZD1"), null, "1 is not base32");
  assert.equal(base32Decode(newSecret())!.length, 20);
  assert.equal(groupSecret("ABCDEFGHIJ"), "ABCD EFGH IJ");
});

test("RFC 6238 test values (8 digits) and their 6-digit forms", () => {
  const cases: [number, string][] = [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]];
  for (const [t, want] of cases) {
    assert.equal(hotp(RFC_SECRET, Math.floor(t / 30), 8), want, `T=${t}`);
    assert.equal(verifyTotp(B32, want.slice(2), t * 1000), stepAt(t * 1000), `6-digit at T=${t}`);
  }
});

test("a code is good for one step either side of now, and never twice", () => {
  const now = 1_700_000_000_000, s = stepAt(now);
  const at = (step: number) => hotp(RFC_SECRET, step);
  assert.equal(verifyTotp(B32, at(s - 1), now), s - 1);
  assert.equal(verifyTotp(B32, at(s + 1), now), s + 1);
  assert.equal(verifyTotp(B32, at(s - 2), now), null, "a minute old is too old");
  assert.equal(verifyTotp(B32, at(s), now, s), null, "the step already used is refused");
  assert.equal(verifyTotp(B32, at(s - 1), now, s - 1), null, "and so is any earlier one");
  assert.equal(verifyTotp(B32, at(s + 1), now, s), s + 1, "a later code still works");
  assert.equal(verifyTotp(B32, `${at(s).slice(0, 3)} ${at(s).slice(3)}`, now), s, "spaces as the apps show them");
  assert.equal(verifyTotp(B32, "12345", now), null);
  assert.equal(verifyTotp(B32, "abcdef", now), null);
  assert.equal(normalizeCode("12a456"), "");
});

test("the otpauth address names the organization and account", () => {
  const u = otpauthUri("Acme Command", "jane.doe", B32);
  assert.equal(u, `otpauth://totp/Acme%20Command%3Ajane.doe?secret=${B32}&issuer=Acme%20Command&algorithm=SHA1&digits=6&period=30`);
  assert.match(otpauthUri("  ", "x", B32), /^otpauth:\/\/totp\/RAMP%3Ax\?/);
});

test("recovery codes: ten, unique, no look-alike characters, matched however typed", () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) {
    assert.match(c, /^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
    assert.ok(isRecoveryShape(c));
    assert.equal(recoveryHash(c.toUpperCase().replace("-", " ")), recoveryHash(c));
  }
  assert.equal(normalizeRecovery("ABCDE-FGHJK"), "abcdefghjk");
  assert.equal(isRecoveryShape("123456"), false, "a six-digit code is not a recovery code");
  assert.equal(isRecoveryShape("1234567890"), false);
});

test("the policy: optional, administrators and external assessors, or everyone", () => {
  const admin = { is_admin: 1, external_org: null }, assessor = { is_admin: 0, external_org: "C3PAO LLC" }, staff = { is_admin: 0, external_org: null };
  assert.equal(mfaPolicyOf("bogus"), "optional");
  assert.equal(mfaPolicyOf(undefined), "optional");
  assert.deepEqual([admin, assessor, staff].map((u) => mfaRequiredFor("optional", u)), [false, false, false]);
  assert.deepEqual([admin, assessor, staff].map((u) => mfaRequiredFor("admins", u)), [true, true, false]);
  assert.deepEqual([admin, assessor, staff].map((u) => mfaRequiredFor("all", u)), [true, true, true]);
});
