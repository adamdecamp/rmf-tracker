import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNessus, readScanUploads, catFor, hostKey, dueDate, scanControlResults } from "../src/lib/scan-core.ts";
import { makeNessus, VULNS } from "./scan/fixtures.ts";
import { makeZip } from "./stig/fixtures.ts";

const end = new Date("2026-11-20T15:00:00Z");

test(".nessus parsing: hosts, properties, findings, info and compliance items", () => {
  const s = parseNessus(makeNessus([{ name: "web01", ip: "10.0.0.5", fqdn: "web01.example.test", end, vulns: VULNS }]));
  assert.equal(s.reportName, "TEST Weekly Credentialed Scan");
  assert.equal(s.policyName, "TEST ACAS Policy");
  const h = s.hosts[0];
  assert.equal(h.ip, "10.0.0.5");
  assert.equal(h.fqdn, "web01.example.test");
  assert.equal(h.os, "Microsoft Windows Server 2022");
  assert.equal(h.credentialed, true);
  assert.equal(h.end, end.toISOString());
  assert.equal(h.vulns.length, 5, "info and compliance items are not vulnerabilities");
  assert.equal(h.info, 1);
  assert.equal(h.compliance, 1);
  const v = h.vulns[0];
  assert.deepEqual(v.cves, ["CVE-2026-0001", "CVE-2026-0002"]);
  assert.deepEqual(v.iavm, ["2026-A-0001"]);
  assert.equal(v.exploit, true);
  assert.equal(v.cvss3, 8.5);
  assert.equal(v.solution, "Upgrade <product> to the latest version.");
  assert.match(v.output, /Fixed version : 120\.0/);
  assert.equal(hostKey(h), "web01.example.test");
});

test("DoD categories: DISA stig_severity wins, otherwise Critical/High → CAT I", () => {
  assert.equal(catFor(4), "high");
  assert.equal(catFor(3), "high");
  assert.equal(catFor(2), "medium");
  assert.equal(catFor(1), "low");
  assert.equal(catFor(2, "I"), "high");
  assert.equal(catFor(4, "III"), "low");
  const h = parseNessus(makeNessus([{ name: "a", ip: "10.0.0.1", end, vulns: VULNS }])).hosts[0];
  assert.deepEqual(h.vulns.map((v) => v.cat), ["high", "high", "medium", "low", "high"]);
});

test("credentialed detection on older scanners and time parsing without timestamps", () => {
  const s = parseNessus(makeNessus([
    { name: "a", ip: "10.0.0.1", credentialed: "legacy-yes", end, vulns: VULNS },
    { name: "b", ip: "10.0.0.2", credentialed: "legacy-no", end, vulns: VULNS },
    { name: "c", ip: "10.0.0.3", credentialed: false, end, vulns: [] },
  ]));
  assert.deepEqual(s.hosts.map((h) => h.credentialed), [true, false, false]);
  // HOST_END text carries no time zone, so it is read as server-local time.
  assert.ok(Math.abs(Date.parse(s.hosts[0].end!) - end.getTime()) <= 14 * 3600_000, "HOST_END text parsed when HOST_END_TIMESTAMP is absent");
  assert.equal(hostKey(s.hosts[2]), "10.0.0.3", "falls back to IP");
});

test("rejects DTDs, non-Nessus XML, and empty scans; reads ZIPs", () => {
  assert.throws(() => parseNessus('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><NessusClientData_v2/>'), /DTD/);
  assert.throws(() => parseNessus("<CHECKLIST/>"), /Not a \.nessus/);
  assert.throws(() => parseNessus("<NessusClientData_v2><Report name=\"x\"></Report></NessusClientData_v2>"), /no hosts/);
  const zip = makeZip([{ name: "scans/w1.nessus", data: Buffer.from(makeNessus([{ name: "a", ip: "10.0.0.1", end, vulns: VULNS }])) }, { name: "notes.txt", data: Buffer.from("x") }]);
  const out = readScanUploads([{ name: "acas.zip", data: zip }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, "w1.nessus");
  assert.throws(() => readScanUploads([{ name: "x.zip", data: makeZip([{ name: "a.txt", data: Buffer.from("x") }]) }]), /no \.nessus/);
});

test("control roll-up: RA-5 scan age and credentials, SI-2 remediation deadlines", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  assert.equal(dueDate("2026-11-01T00:00:00Z", "high"), "2026-12-01");
  const hosts = [{ key: "a", credentialed: true, end: "2026-11-25T00:00:00Z" }, { key: "b", credentialed: false, end: "2026-10-01T00:00:00Z" }];
  const r = Object.fromEntries(scanControlResults(hosts, [{ cat: "high", firstSeen: "2026-10-15T00:00:00Z", label: "x" }, { cat: "medium", firstSeen: "2026-10-15T00:00:00Z", label: "y" }], now).map((x) => [x.control, x]));
  assert.equal(r["ra-5"].result, "Other Than Satisfied");
  assert.match(r["ra-5"].finding, /Not scanned within 30 days: b/);
  assert.equal(r["ra-5.5"].result, "Other Than Satisfied");
  assert.equal(r["si-2"].result, "Other Than Satisfied", "CAT I first seen 47 days ago is past its 30-day window");
  assert.equal(r["si-2"].severity, "High");
  const ok = Object.fromEntries(scanControlResults([hosts[0]], [{ cat: "medium", firstSeen: "2026-10-15T00:00:00Z", label: "y" }], now).map((x) => [x.control, x.result]));
  assert.deepEqual(ok, { "ra-5": "Satisfied", "ra-5.5": "Satisfied", "si-2": "Satisfied" });
});
