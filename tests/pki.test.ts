import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { parseCertBundle, parseCrl, crlSignedBy, validateClientCert, certIdentity, crlUrls, signCert, verifySignedCert, certFromProxyHeader } from "../src/lib/pki-core.ts";
// @ts-expect-error plain .mjs helper
import { makeTestPki } from "./pki/make-test-pki.mjs";

const haveOpenssl = (() => { try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const dir = haveOpenssl ? makeTestPki(fs.mkdtempSync(path.join(os.tmpdir(), "rmf-pki-"))) : "";
const read = (f: string) => fs.readFileSync(path.join(dir, f));
const opts = { skip: !haveOpenssl && "openssl not installed" };

test("reads PEM, DER and PKCS#7 trust bundles", opts, () => {
  assert.equal(parseCertBundle(read("bundle.pem")).length, 2);
  assert.equal(parseCertBundle(read("bundle.p7b")).length, 2, "DER .p7b as DoD distributes");
  const pemP7 = `-----BEGIN PKCS7-----\n${read("bundle.p7b").toString("base64")}\n-----END PKCS7-----\n`;
  assert.equal(parseCertBundle(pemP7).length, 2, "PEM-wrapped .p7b");
  assert.equal(parseCertBundle(new X509Certificate(read("root.pem")).raw).length, 1, "single DER cert");
});

test("CRL parsing and signature", opts, () => {
  const crl = parseCrl(read("ca.crl"));
  const [root, ca] = parseCertBundle(read("bundle.pem"));
  assert.ok(crlSignedBy(crl, ca));
  assert.ok(!crlSignedBy(crl, root), "wrong issuer rejected");
  assert.ok(crl.revoked.has(new X509Certificate(read("roe.pem")).serialNumber.replace(/^0+/, "").toUpperCase()));
  assert.deepEqual(crlUrls(new X509Certificate(read("jane.pem"))), ["http://crl.test.invalid/TESTIDCA70.crl"]);
});

test("chain, revocation and key usage decisions", opts, () => {
  const pool = parseCertBundle(read("bundle.p7b"));
  const crls = [parseCrl(read("ca.crl"))];
  const jane = new X509Certificate(read("jane.pem")), roe = new X509Certificate(read("roe.pem")), email = new X509Certificate(read("email.pem"));
  assert.equal(validateClientCert(jane, pool, crls, "require").ok, true);
  assert.match((validateClientCert(roe, pool, crls, "require") as { error: string }).error, /revoked/);
  assert.equal(validateClientCert(roe, pool, crls, "off").ok, true, "revocation can be disabled");
  assert.match((validateClientCert(email, pool, crls, "require") as { error: string }).error, /authentication/);
  assert.match((validateClientCert(jane, pool, [], "require") as { error: string }).error, /No CRL/, "fails closed without a CRL");
  assert.match((validateClientCert(jane, pool, crls, "require", new Date(Date.now() + 60 * 86400000)) as { error: string }).error, /expired/, "stale CRL fails closed");
  assert.match((validateClientCert(jane, [pool[1]], crls, "require") as { error: string }).error, /No trusted issuer|root/, "intermediate alone is not a trust anchor");
  const server = new X509Certificate(read("server.pem"));
  assert.match((validateClientCert(server, pool, crls, "off") as { error: string }).error, /authentication/);
});

test("DoD and PIV identity", opts, () => {
  const id = certIdentity(new X509Certificate(read("jane.pem")));
  assert.equal(id.cn, "DOE.JANE.Q.1234567890");
  assert.equal(id.edipi, "1234567890");
  assert.equal(id.upn, "1234567890@mil");
  assert.equal(id.email, "jane.doe@example.test");
});

test("forwarded certificate headers cannot be forged", opts, () => {
  const der = new X509Certificate(read("jane.pem")).raw;
  const sig = signCert("k1", der);
  assert.ok(verifySignedCert("k1", der.toString("base64"), sig));
  assert.equal(verifySignedCert("k2", der.toString("base64"), sig), null);
  assert.equal(verifySignedCert("k1", new X509Certificate(read("roe.pem")).raw.toString("base64"), sig), null);
  assert.equal(certFromProxyHeader(der.toString("base64"))?.fingerprint256, new X509Certificate(der).fingerprint256);
  assert.equal(certFromProxyHeader(encodeURIComponent(read("jane.pem").toString()))?.fingerprint256, new X509Certificate(der).fingerprint256);
});
