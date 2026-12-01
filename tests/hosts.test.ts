// Which outbound hosts the configuration needs, merged per host, with what's missing first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hostsOf, refusedHosts, hostNeeds } from "../src/lib/hosts-core.ts";

test("needed hosts: parsed from URLs and refusal messages, merged per host, missing first", () => {
  assert.deepEqual(hostsOf(["http://crl.disa.mil/x.crl", "https://WWW.CISA.gov/feed", "ldap://x", "not a url"]), ["crl.disa.mil", "www.cisa.gov"]);
  assert.deepEqual(refusedHosts([
    "Add api.example.com to the outbound allow list (Settings & data) before this connector can reach it.",
    "2026-12-01 07:52 UTC: 1 of 2 downloaded; http://a/x.crl: Outbound host crl.test.invalid is not on the allow list.",
    "HTTP 500",
  ]), ["api.example.com", "crl.test.invalid"]);
  const rows = hostNeeds(
    [{ host: "crl.disa.mil", why: "CRL download" }, { host: "www.cisa.gov", why: "KEV" }, { host: "crl.disa.mil", why: "CRL download" }],
    [{ host: "api.example.com", why: "Connector: Tenable" }],
    ["WWW.CISA.GOV"]);
  assert.deepEqual(rows.map((r) => [r.host, r.allowed, r.refused, r.why.join("|")]), [
    ["api.example.com", false, true, "Connector: Tenable"],
    ["crl.disa.mil", false, false, "CRL download"],
    ["www.cisa.gov", true, false, "KEV"],
  ]);
});
