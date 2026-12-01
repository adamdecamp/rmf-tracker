// The settings page's list of outbound hosts the configuration needs, from real settings, trust store and connectors.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { run, setSetting } from "../../src/lib/db.ts";
// @ts-expect-error plain .mjs helper
import { makeTestPki } from "../pki/make-test-pki.mjs";

const haveOpenssl = (() => { try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("outbound needs: KEV, the trust store's CRL addresses, and hosts a connector was refused", { skip: !haveOpenssl && "openssl not installed" }, async () => {
  const { outboundNeeds } = await import("../../src/lib/hosts.ts");
  const { importTrust } = await import("../../src/lib/pki.ts");
  assert.deepEqual(outboundNeeds(), [], "nothing turned on");
  const dir = makeTestPki(fs.mkdtempSync(path.join(os.tmpdir(), "rmf-hosts-")));
  importTrust("bundle.pem", fs.readFileSync(path.join(dir, "bundle.pem")));
  setSetting("kev_auto", "1");
  setSetting("crl_auto", "1");
  setSetting("allowed_hosts", "www.cisa.gov");
  run("INSERT INTO integ_connectors(product, impl, name, last_error) VALUES ('tenable_sc', 'tenable_sc_api', 'ACAS', 'Add acas.example.mil to the outbound allow list (Settings & data) before this connector can reach it.')");
  run("INSERT INTO integ_connectors(product, impl, name, config) VALUES ('splunk_es', 'splunk_search_api', 'Splunk', ?)", JSON.stringify({ baseUrl: "https://splunk.example.mil:8089", search: "x", usernameEnv: "RMF_INTEG_X" }));
  run("INSERT INTO integ_connectors(product, impl, name, config, enabled) VALUES ('splunk_es', 'splunk_search_api', 'Old', ?, 0)", JSON.stringify({ baseUrl: "https://old.example.mil" }));
  run("INSERT INTO integ_connectors(product, impl, name, config) VALUES ('defender', 'defender_api', 'MDE', ?)", JSON.stringify({ cloud: "gcc-high", tenantId: "t" }));
  const rows = outboundNeeds();
  const by = new Map(rows.map((r) => [r.host, r]));
  assert.equal(by.get("www.cisa.gov")?.allowed, true);
  assert.match(by.get("crl.test.invalid")?.why.join() ?? "", /CRL download \(a trusted CA's distribution point\)/);
  assert.equal(by.get("acas.example.mil")?.refused, true);
  assert.deepEqual(by.get("splunk.example.mil")?.why, ["Connector: Splunk"], "from an enabled connector's settings");
  assert.ok(!by.has("old.example.mil"), "a disabled connector isn't counted");
  for (const h of ["login.microsoftonline.us", "api-gov.securitycenter.microsoft.us"]) assert.deepEqual(by.get(h)?.why, ["Connector: MDE"], h + " for Defender in GCC High");
  assert.ok(!by.has("login.microsoftonline.com"), "not the commercial cloud's sign-in host");
  assert.equal(rows[rows.length - 1].host, "www.cisa.gov", "allowed hosts last");
});
