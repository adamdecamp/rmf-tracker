// Kept certificates are checked again when the trust store or CRLs change: a CRL loaded after upload that lists the
// certificate marks it revoked, writes the audit log, and the check doesn't rerun until something changes again.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { get, run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";
// @ts-expect-error plain .mjs helper
import { makeTestPki } from "../pki/make-test-pki.mjs";

const haveOpenssl = (() => { try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("certificate chains: rechecked when a CRL arrives, newly revoked ones audited, idle otherwise", { skip: !haveOpenssl && "openssl not installed" }, async () => {
  const { importTrust, importCrl } = await import("../../src/lib/pki.ts");
  const { certificates, recheckChains } = await import("../../src/lib/certs.ts");
  const dir = makeTestPki(fs.mkdtempSync(path.join(os.tmpdir(), "rmf-chain-")));
  const read = (f: string) => fs.readFileSync(path.join(dir, f));
  const sid = system("TEST cert chains");
  const roe = new X509Certificate(read("roe.pem")), ca = new X509Certificate(read("ca.pem"));
  const id = Number(run("INSERT INTO certificates(system_id, name, use, subject, issuer, sha256, source, chain_status, pem) VALUES (?,?,?,?,?,?, 'Uploaded', '', ?)",
    sid, "Portal", "TLS client", roe.subject, roe.issuer, roe.fingerprint256, roe.toString() + ca.toString()).lastInsertRowid);
  const row = () => get<{ chain_status: string; chain_detail: string }>("SELECT chain_status, chain_detail FROM certificates WHERE id = ?", id)!;

  importTrust("bundle.pem", read("bundle.pem"));
  certificates(sid);
  assert.equal(row().chain_status, "Trusted");
  assert.match(row().chain_detail, /No CRL from "TEST DOD ID CA-70" is loaded/);
  assert.equal(recheckChains(), null, "nothing changed, so no recheck");

  importCrl("ca.crl", read("ca.crl"));
  certificates(sid);
  assert.equal(row().chain_status, "Revoked");
  const a = get<{ action: string; details: string }>("SELECT action, details FROM audit_log WHERE action = 'Certificate found revoked' AND entity_id = ?", String(id))!;
  assert.match(a.details, /Portal/);

  const forced = recheckChains(sid)!;
  assert.deepEqual([forced.checked, forced.changed, forced.revoked], [1, 0, []], "a forced recheck of this system finds nothing new");
});
