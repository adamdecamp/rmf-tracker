// Removing a trusted CA: only by a real fingerprint, only a file in the trust store, and an unknown CA is reported
// rather than "removed".
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
// @ts-expect-error plain .mjs helper
import { makeTestPki } from "../pki/make-test-pki.mjs";

const haveOpenssl = (() => { try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("removeTrust takes a fingerprint from the trust store and nothing else", { skip: !haveOpenssl && "openssl not installed" }, async () => {
  const { importTrust, removeTrust, trustStore, PKI_DIR, TRUST_DIR } = await import("../../src/lib/pki.ts");
  const dir = makeTestPki(fs.mkdtempSync(path.join(os.tmpdir(), "rmf-trust-")));
  importTrust("bundle.pem", fs.readFileSync(path.join(dir, "bundle.pem")));
  const before = trustStore().cas;
  assert.ok(before.length >= 1);

  // A path is not a fingerprint: a .pem outside the trust store stays.
  const outside = path.join(PKI_DIR, "keep.pem");
  fs.writeFileSync(outside, "not a CA");
  assert.throws(() => removeTrust("../keep"), /not a certificate fingerprint/);
  assert.throws(() => removeTrust(""), /not a certificate fingerprint/);
  assert.ok(fs.existsSync(outside));

  assert.throws(() => removeTrust("AB:".repeat(31) + "AB"), /not in the trust store/, "an unknown CA isn't reported as removed");
  assert.equal(trustStore().cas.length, before.length);

  removeTrust(before[0].fingerprint);
  assert.equal(trustStore().cas.length, before.length - 1);
  assert.ok(!trustStore().cas.some((c) => c.fingerprint === before[0].fingerprint));
  assert.ok(fs.readdirSync(TRUST_DIR).length === before.length - 1);
  assert.throws(() => removeTrust(before[0].fingerprint), /not in the trust store/, "removing it twice is refused");
});
