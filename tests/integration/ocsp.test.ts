// OCSP and CRL download over plain http, end to end: a local responder backed by `openssl ocsp` answers requests for a
// certificate whose AIA names it, and a CRL is downloaded from a local http address. Connected mode and the host allow
// list still apply.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { setSetting, get, run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";
// @ts-expect-error plain .mjs helper
import { makeTestPki } from "../pki/make-test-pki.mjs";

const haveOpenssl = (() => { try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("OCSP at sign-in and CRL download work over http, within connected mode and the allow list", { skip: !haveOpenssl && "openssl not installed" }, async () => {
  const { ocspStatus, importTrust, refreshCrls, trustStore, scheduledCrlRefresh, crlAutoState } = await import("../../src/lib/pki.ts");
  const { recheckChainsNow } = await import("../../src/lib/certs.ts");
  const dir = makeTestPki(fs.mkdtempSync(path.join(os.tmpdir(), "rmf-ocsp-int-")));
  const ossl = (...a: string[]) => execFileSync("openssl", a, { cwd: dir, stdio: "ignore" });

  // A local responder: each POSTed request is answered by openssl from the test CA's index; GET /ca.crl serves the CRL.
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/ca.crl") { res.writeHead(200, { "Content-Type": "application/pkix-crl" }); res.end(fs.readFileSync(path.join(dir, "ca.crl"))); return; }
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      fs.writeFileSync(path.join(dir, "req.der"), Buffer.concat(chunks));
      ossl("ocsp", "-index", "index.txt", "-CA", "ca.pem", "-rsigner", "ca.pem", "-rkey", "ca.key", "-reqin", "req.der", "-respout", "resp.der", "-ndays", "1");
      res.writeHead(200, { "Content-Type": "application/ocsp-response" });
      res.end(fs.readFileSync(path.join(dir, "resp.der")));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  try {
    // A user certificate whose AIA names the local responder.
    fs.writeFileSync(path.join(dir, "aia.cnf"), `[a]\nbasicConstraints = CA:false\nkeyUsage = critical, digitalSignature\nextendedKeyUsage = clientAuth\nauthorityInfoAccess = OCSP;URI:http://127.0.0.1:${port}/\n`);
    ossl("genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256", "-out", "kim.key");
    ossl("req", "-new", "-key", "kim.key", "-subj", "/C=US/O=U.S. Government/OU=DoD/OU=PKI/CN=KIM.LEE.1111111111", "-out", "kim.csr");
    ossl("ca", "-batch", "-config", "ca.cnf", "-extfile", "aia.cnf", "-extensions", "a", "-in", "kim.csr", "-out", "kim.pem", "-notext");
    const kim = new X509Certificate(fs.readFileSync(path.join(dir, "kim.pem"))), ca = new X509Certificate(fs.readFileSync(path.join(dir, "ca.pem")));

    setSetting("network_mode", "airgapped");
    assert.deepEqual(await ocspStatus(kim, ca), { status: "undetermined", why: "OCSP needs connected mode." });
    setSetting("network_mode", "connected");
    setSetting("allowed_hosts", "raw.githubusercontent.com");
    const blocked = await ocspStatus(kim, ca);
    assert.equal(blocked.status, "undetermined"); assert.match((blocked as { why: string }).why, /127\.0\.0\.1 is not on the allow list/);
    // The allow list is split on whitespace and commas; a host with an "s" in it (most) once split apart and was refused.
    setSetting("allowed_hosts", "crls.example.mil\nsomething.test, 127.0.0.1");
    assert.deepEqual(await ocspStatus(kim, ca), { status: "good" });
    const { pkiFetch } = await import("../../src/lib/network.ts");
    await assert.rejects(pkiFetch("http://crls.example.mil/a.crl", {}, 2000), (e: Error) => !/allow list/.test(e.message));

    // The certificate inventory asks the same responder on a manual recheck.
    const sid = system("TEST inventory OCSP");
    const cid = Number(run("INSERT INTO certificates(system_id, name, use, sha256, source, pem) VALUES (?, 'VPN', 'TLS client', ?, 'Uploaded', ?)", sid, kim.fingerprint256, kim.toString() + ca.toString()).lastInsertRowid);
    const inv = () => get<{ ocsp_status: string; ocsp_checked: string | null }>("SELECT ocsp_status, ocsp_checked FROM certificates WHERE id = ?", cid)!;
    const first = await recheckChainsNow(sid, null);
    assert.equal(first.ocspAsked, 1);
    assert.equal(inv().ocsp_status, "Good"); assert.ok(inv().ocsp_checked);

    // Revoked at the CA: a cached good answer stands until it lapses, then the responder says revoked.
    ossl("ca", "-config", "ca.cnf", "-revoke", "kim.pem", "-crl_reason", "keyCompromise");
    assert.deepEqual(await ocspStatus(kim, ca), { status: "good" }, "cached");
    (globalThis as { __ocsp?: Map<string, unknown> }).__ocsp?.clear();
    assert.deepEqual(await ocspStatus(kim, ca), { status: "revoked" });
    const again = await recheckChainsNow(sid, null);
    assert.deepEqual(again.revoked, ["VPN"]);
    assert.equal(inv().ocsp_status, "Revoked");
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Certificate found revoked' AND entity_id = ?", String(cid)));

    // An unreachable responder: the failure is remembered briefly, so pages don't wait on it again and again.
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
    const deadPort = (closed.address() as { port: number }).port;
    await new Promise<void>((r) => closed.close(() => r()));
    fs.writeFileSync(path.join(dir, "dead.cnf"), `[a]\nbasicConstraints = CA:false\nkeyUsage = critical, digitalSignature\nextendedKeyUsage = clientAuth\nauthorityInfoAccess = OCSP;URI:http://127.0.0.1:${deadPort}/\n`);
    ossl("req", "-new", "-key", "kim.key", "-subj", "/C=US/O=U.S. Government/OU=DoD/OU=PKI/CN=LEE.PAT.2222222222", "-out", "pat.csr");
    ossl("ca", "-batch", "-config", "ca.cnf", "-extfile", "dead.cnf", "-extensions", "a", "-in", "pat.csr", "-out", "pat.pem", "-notext");
    const pat = new X509Certificate(fs.readFileSync(path.join(dir, "pat.pem")));
    const down = await ocspStatus(pat, ca);
    assert.equal(down.status, "undetermined");
    const downAgain = await ocspStatus(pat, ca);
    assert.match((downAgain as { why: string }).why, /remembered for up to two minutes/);

    // CRL download over http (DoD CRL addresses are http), verified against the imported CA.
    importTrust("bundle.pem", fs.readFileSync(path.join(dir, "bundle.pem")));
    setSetting("crl_urls", `http://127.0.0.1:${port}/ca.crl`);
    const out = await refreshCrls();
    assert.ok(out.some((x) => /: ok$/.test(x)), out.join("; "));
    assert.ok(trustStore().cas.some((c) => c.crl), "the downloaded CRL is attached to its CA");

    // The scheduled download: off until turned on, then runs, then waits.
    assert.equal(await scheduledCrlRefresh(), null, "off by default");
    setSetting("crl_auto", "1");
    const sched = await scheduledCrlRefresh();
    assert.equal(sched?.ok, 1);
    assert.match(crlAutoState().result, /1 of 2 downloaded; http:\/\/crl\.test\.invalid\/TESTIDCA70\.crl: Outbound host crl\.test\.invalid is not on the allow list/, "failures are reported");
    assert.equal(await scheduledCrlRefresh(), null, "just ran: not due again");
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Refreshed CRLs (scheduled)'"));
  } finally {
    server.close();
  }
});
