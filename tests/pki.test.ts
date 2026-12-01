import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { crlRefreshDue, parseCertBundle, parseCrl, crlSignedBy, inventoryChain, ocspRequest, parseOcspResponse, ocspVerdict, validateClientCert, certIdentity, crlUrls, signCert, verifySignedCert, certFromProxyHeader } from "../src/lib/pki-core.ts";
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
  const noCrl = validateClientCert(jane, pool, [], "require") as { code?: string; chain?: X509Certificate[] };
  assert.equal(noCrl.code, "no-crl"); assert.equal(noCrl.chain?.length, 3, "with the chain, so sign-in can ask OCSP");
  assert.equal((validateClientCert(jane, pool, crls, "require", new Date(Date.now() + 60 * 86400000)) as { code?: string }).code, "stale-crl");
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

test("inventory chain check: trusted, chained, incomplete, revoked, self-signed and a forged issuer", opts, () => {
  const [root, ca] = parseCertBundle(read("bundle.pem"));
  const crls = [parseCrl(read("ca.crl"))];
  const jane = new X509Certificate(read("jane.pem")), roe = new X509Certificate(read("roe.pem"));
  const trusted = new Set([root.fingerprint256]);
  const t = inventoryChain(jane, [ca, root], crls, trusted);
  assert.equal(t.status, "Trusted");
  assert.match(t.detail, /Chains to TEST DOD ID CA-70 → TEST DoD Root CA 3, a root in the app's trust store. Not revoked on the CRL from "TEST DOD ID CA-70"/);
  assert.match(inventoryChain(jane, [ca, root], [], trusted).detail, /No CRL from "TEST DOD ID CA-70" is loaded/);
  assert.equal(inventoryChain(jane, [ca, root], crls, new Set()).status, "Chained", "a complete chain whose root isn't in the trust store");
  assert.deepEqual(inventoryChain(roe, [ca, root], crls, trusted).status, "Revoked");
  const inc = inventoryChain(jane, [ca], crls, trusted);
  assert.equal(inc.status, "Incomplete"); assert.match(inc.detail, /No CA certificate for "TEST DoD Root CA 3".*stops at "TEST DOD ID CA-70"/);
  assert.equal(inventoryChain(jane, [], [], trusted).status, "Incomplete");
  assert.equal(inventoryChain(root, [], [], trusted).status, "Self-signed");
  // A CA with the intermediate's name but another key: named as issuer, but it can't have signed jane's certificate.
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-forged-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(d, "k.pem"), "-subj", "/C=US/O=U.S. Government/OU=TEST/OU=PKI/CN=TEST DOD ID CA-70",
    "-addext", "basicConstraints=critical,CA:TRUE", "-days", "30", "-out", path.join(d, "forged.pem")], { stdio: "ignore" });
  const forged = new X509Certificate(fs.readFileSync(path.join(d, "forged.pem")));
  const bad = inventoryChain(jane, [forged, root], crls, trusted);
  assert.equal(bad.status, "Signature invalid"); assert.match(bad.detail, /"TEST DOD ID CA-70" is named as issuer, but its key doesn't verify this certificate's signature/);
  assert.equal(inventoryChain(jane, [forged, ca, root], crls, trusted).status, "Trusted", "the real issuer is found among same-named CAs");
});

test("OCSP: openssl answers RAMP's request; good, revoked, delegated, wrong signer and expired responses", opts, () => {
  // RFC 6960 request built here, answered by openssl ocsp from the test CA's index.
  const [root, ca] = parseCertBundle(read("bundle.pem"));
  const jane = new X509Certificate(read("jane.pem")), roe = new X509Certificate(read("roe.pem"));
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-ocsp-"));
  const respond = (leaf: X509Certificate, signer: string, key: string, extra: string[] = [], other: string[] = []) => {
    fs.writeFileSync(path.join(d, "req.der"), ocspRequest(leaf, ca));
    execFileSync("openssl", ["ocsp", "-index", path.join(dir, "index.txt"), "-CA", path.join(dir, "ca.pem"), "-rsigner", signer, "-rkey", key, "-reqin", path.join(d, "req.der"), "-respout", path.join(d, "resp.der"), ...extra, ...other], { stdio: "ignore", cwd: dir });
    return parseOcspResponse(fs.readFileSync(path.join(d, "resp.der")));
  };
  const caSigned = (leaf: X509Certificate, extra: string[] = []) => respond(leaf, path.join(dir, "ca.pem"), path.join(dir, "ca.key"), ["-ndays", "1"], extra);
  // openssl parsed RAMP's request and answered for the same certificate.
  const good = caSigned(jane);
  const isGood = (v: ReturnType<typeof ocspVerdict>) => {
    assert.ok(v.ok, v.ok ? "" : v.error);
    assert.equal(v.status, "good"); assert.equal(v.revokedAt, null);
    const hrs = (v.nextUpdate!.getTime() - Date.now()) / 3_600_000;
    assert.ok(hrs > 23 && hrs <= 24.1, `nextUpdate about a day out (${hrs.toFixed(1)} h)`);
  };
  isGood(ocspVerdict(good, jane, ca));
  const rev = ocspVerdict(caSigned(roe), roe, ca);
  assert.equal(rev.ok && rev.status, "revoked");
  assert.match((ocspVerdict(good, roe, ca) as { error: string }).error, /doesn't cover this certificate/);
  assert.match((ocspVerdict(good, jane, root) as { error: string }).error, /isn't signed by the issuing CA/);
  assert.match((ocspVerdict(good, jane, ca, new Date(Date.now() + 3 * 86400000)) as { error: string }).error, /expired/);
  // A delegated responder: issued by the CA for OCSP signing, its certificate carried in the response.
  fs.writeFileSync(path.join(d, "ext.cnf"), "[r]\nextendedKeyUsage = OCSPSigning\nbasicConstraints = CA:FALSE\n");
  execFileSync("openssl", ["req", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(d, "r.key"), "-subj", "/CN=TEST OCSP Responder", "-out", path.join(d, "r.csr")], { stdio: "ignore" });
  execFileSync("openssl", ["x509", "-req", "-in", path.join(d, "r.csr"), "-CA", path.join(dir, "ca.pem"), "-CAkey", path.join(dir, "ca.key"), "-CAcreateserial", "-days", "30", "-extfile", path.join(d, "ext.cnf"), "-extensions", "r", "-out", path.join(d, "r.pem")], { stdio: "ignore" });
  const del = respond(jane, path.join(d, "r.pem"), path.join(d, "r.key"), ["-ndays", "1"]);
  assert.equal(del.certs.length, 1, "the responder's certificate is in the response");
  isGood(ocspVerdict(del, jane, ca));
  // A responder certificate without the OCSP signing purpose isn't accepted.
  const plain = respond(jane, path.join(dir, "jane.pem"), path.join(dir, "jane.key"), ["-ndays", "1"]);
  assert.match((ocspVerdict(plain, jane, ca) as { error: string }).error, /isn't signed by the issuing CA or a responder it authorized/);
});

test("scheduled CRL download: every 12 hours, sooner near a CRL's next update, at most one try an hour", () => {
  const now = new Date("2026-12-01T12:00:00Z"), h = (n: number) => new Date(now.getTime() + n * 3_600_000);
  assert.equal(crlRefreshDue(null, null, [], now), true, "never downloaded");
  assert.equal(crlRefreshDue(h(-13), h(-13), [h(48)], now), true, "12 hours since the last success");
  assert.equal(crlRefreshDue(h(-2), h(-2), [h(48)], now), false, "recent, and no CRL near its next update");
  assert.equal(crlRefreshDue(h(-2), h(-2), [h(5)], now), true, "a CRL's next update within 6 hours");
  assert.equal(crlRefreshDue(h(-2), h(-2), [h(-1)], now), true, "a CRL already past its next update");
  assert.equal(crlRefreshDue(null, h(-0.5), [h(-1)], now), false, "tried half an hour ago: wait");
  assert.equal(crlRefreshDue(h(-2), h(-2), [null], now), false, "a CRL without a next update doesn't force one");
});

test("after OCSP vouches for the user's certificate, a revoked issuing CA still blocks sign-in", opts, () => {
  const pool = parseCertBundle(read("bundle.pem"));
  const [root, ca] = pool;
  const jane = new X509Certificate(read("jane.pem"));
  assert.equal(validateClientCert(jane, pool, [], "require", new Date(), true).ok, true, "no CA revocation lists: nothing more to check");
  // A root CRL (ARL) that revokes the intermediate, made with a throwaway CA database for the root.
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-arl-"));
  const exp = ca.validToDate.toISOString().replace(/[-:T]/g, "").slice(2, 14) + "Z";
  const subj = "/" + ca.subject.split("\n").join("/");
  fs.writeFileSync(path.join(d, "index.txt"), `R\t${exp}\t260101000000Z\t${ca.serialNumber}\tunknown\t${subj}\n`);
  fs.writeFileSync(path.join(d, "crlnumber"), "01\n");
  fs.writeFileSync(path.join(d, "root.cnf"), `[ca]\ndefault_ca = r\n[r]\ndatabase = ${path.join(d, "index.txt").replace(/\\/g, "/")}\ncrlnumber = ${path.join(d, "crlnumber").replace(/\\/g, "/")}\ndefault_md = sha256\ndefault_crl_days = 30\n`);
  execFileSync("openssl", ["ca", "-gencrl", "-config", path.join(d, "root.cnf"), "-keyfile", path.join(dir, "root.key"), "-cert", path.join(dir, "root.pem"), "-out", path.join(d, "arl.pem")], { stdio: "ignore" });
  const arl = parseCrl(fs.readFileSync(path.join(d, "arl.pem")));
  assert.ok(crlSignedBy(arl, root));
  const r = validateClientCert(jane, pool, [arl], "require", new Date(), true);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /An issuing CA \(TEST DOD ID CA-70\) has been revoked/);
});
