import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { identsOf, matchAsset, findingKey, obsKey, rekeyAsset, movedKey, riskScore, nextStatus, stigBase, isoTime, sevFromTenable, sevFromDefender, sevFromCvss, emptyAsset, emptyObs, type Ident } from "../src/lib/integ-core.ts";
import { fromXccdf, fromSarif, fromNmap, fromSuricata, fromTenableSc, fromDefenderAlerts, fromDefenderVulns, fromChecklist, sarifProduct } from "../src/lib/integ-parsers-core.ts";
import { parseCkl } from "../src/lib/stig-core.ts";
import { makeCkl } from "./stig/fixtures.ts";

const fx = (f: string) => fs.readFileSync(new URL(`./fixtures/integ/${f}`, import.meta.url), "utf8");

test("normalization keeps unknowns unknown", () => {
  assert.equal(sevFromTenable(4), "critical");
  assert.equal(sevFromTenable(null), null);
  assert.equal(sevFromDefender("UnSpecified"), null);
  assert.equal(sevFromDefender("Informational"), "info");
  assert.equal(sevFromCvss(0), "info");
  assert.equal(sevFromCvss(null), null);
  assert.equal(stigBase("xccdf_mil.disa.stig_rule_SV-900001r2_rule"), "SV-900001");
  assert.equal(stigBase("SV-900001r1_rule"), "SV-900001");
  assert.equal(isoTime("1764300000"), "2025-11-28T03:20:00.000Z");
  assert.equal(isoTime(""), null);
  assert.equal(isoTime("not a date"), null);
});

test("SCAP XCCDF results", () => {
  const b = fromXccdf(fx("scc-results.xml"), "scc");
  assert.equal(b.assets.length, 1);
  assert.deepEqual([b.assets[0].fqdn, b.assets[0].hostname, b.assets[0].ip], ["web01.example.test", "web01", "10.0.0.5"]);
  const by = new Map(b.obs.map((o) => [o.stigRule, o]));
  assert.equal(by.get("SV-900001")!.open, true);
  assert.equal(by.get("SV-900001")!.severity, "high");
  assert.deepEqual(by.get("SV-900001")!.ccis, ["CCI-002450"]);
  assert.equal(by.get("SV-900001")!.remediation, "Enable FIPS mode & reboot.");
  assert.equal(by.get("SV-900002")!.open, false);
  assert.equal(by.get("SV-900003")!.open, false);
  assert.equal(by.get("SV-900005")!.open, null, "notchecked is unknown, not passing");
  assert.equal(b.coverage[0].scope, "config:xccdf_mil.disa.stig_benchmark_TEST_Windows_Server_STIG");
  assert.throws(() => fromXccdf("<x/>", "x"), /No XCCDF TestResult/);
});

test("STIG checklist and SCAP results land on the same configuration finding", () => {
  const ckl = fromChecklist(parseCkl(makeCkl("web01")), "ckl").obs.find((o) => o.stigRule === "SV-900001")!;
  const scc = fromXccdf(fx("scc-results.xml"), "scc").obs.find((o) => o.stigRule === "SV-900001")!;
  const none = () => null;
  assert.equal(findingKey(ckl, 7, "stig_viewer", none).key, findingKey(scc, 7, "scc", none).key);
});

test("SARIF", () => {
  const runs = fromSarif(fx("scan.sarif"), "scan.sarif");
  assert.deepEqual(runs.map((r) => r.product), ["trivy", "codeql"]);
  const t = runs[0].batch.obs[0];
  assert.deepEqual([t.severity, t.confidence, t.cves, t.sourceRef], ["critical", "high", ["CVE-2026-1111"], "Dockerfile#L1"]);
  const c = runs[1].batch.obs[0];
  assert.deepEqual([c.severity, c.confidence, c.cwes], ["medium", "medium", ["CWE-089"]]);
  assert.equal(runs[0].batch.assets[0].appId, runs[1].batch.assets[0].appId);
  assert.equal(sarifProduct("Some New Tool"), "sarif:some-new-tool");
  assert.throws(() => fromSarif("{}", "x"), /No SARIF runs/);
});

test("SARIF: passing and not-applicable results are not findings", () => {
  const doc = { version: "2.1.0", runs: [{ tool: { driver: { name: "Checkov", rules: [{ id: "CKV_1" }, { id: "CKV_2" }, { id: "CKV_3" }] } }, results: [
    { ruleId: "CKV_1", kind: "fail", level: "error", message: { text: "Open security group" } },
    { ruleId: "CKV_2", kind: "pass", level: "none", message: { text: "Encryption is on" } },
    { ruleId: "CKV_3", kind: "notApplicable", message: { text: "No S3 buckets" } },
    { ruleId: "CKV_1", level: "warning", message: { text: "kind defaults to fail" } },
  ] }] };
  const [r] = fromSarif(JSON.stringify(doc), "checkov.sarif");
  assert.deepEqual(r.batch.obs.map((o) => o.description), ["Open security group", "kind defaults to fail"]);
  assert.match(r.batch.warnings.join(" "), /2 passing or not-applicable result\(s\) skipped/);
});

test("Nmap discovery creates assets and services, not findings", () => {
  const b = fromNmap(fx("nmap.xml"), "nmap");
  assert.equal(b.assets.length, 2, "the down host is skipped");
  assert.equal(b.obs.length, 0);
  assert.deepEqual(b.assets[0].ports!.map((p) => p.port), [443, 3389]);
  assert.equal(b.assets[0].fqdn, "web01.example.test");
});

test("Suricata EVE alerts group repeats and skip bad lines", () => {
  const b = fromSuricata(fx("eve.json"), "eve");
  assert.equal(b.obs.length, 2);
  const a = b.obs[0];
  assert.deepEqual([a.type, a.severity, a.assetRef, a.raw.occurrences, a.firstSeen, a.lastSeen], ["alert", "high", "10.0.0.5", 2, "2026-11-27T10:00:01.000Z", "2026-11-27T10:05:01.000Z"]);
  assert.equal(b.obs[1].assetRef, "10.0.0.7", "the internal end of an outbound flow");
  assert.match(b.warnings[0], /1 line/);
  assert.throws(() => fromSuricata(fx("scan.sarif"), "wrong"), /not a Suricata EVE log/, "a file of the wrong kind is an error, not an empty import");
});

test("Tenable.sc analysis and Defender API records", () => {
  const sc = fromTenableSc(JSON.parse(fx("tenable-sc-analysis.json")).response.results, "sc", true);
  assert.equal(sc.obs[0].severity, "critical");
  assert.deepEqual(sc.obs[0].cves, ["CVE-2026-1111", "CVE-2026-2222"]);
  assert.equal(sc.obs[0].exploit, true);
  assert.equal(sc.obs[0].firstSeen, isoTime("1764000000"));
  assert.equal(sc.obs[1].title, "SSL Self-Signed Certificate", "older records use 'name'");
  assert.equal(sc.obs[1].cvss, null, "empty score is unknown, not zero");
  assert.equal(sc.assets[0].netbios, "web01");
  assert.equal(fromTenableSc([], "sc", false).coverage.length, 0, "incremental pulls never imply 'not detected'");
  const machines = JSON.parse(fx("defender-machines.json")).value;
  const al = fromDefenderAlerts(JSON.parse(fx("defender-alerts.json")).value, machines, "mde");
  assert.deepEqual(al.obs.map((o) => [o.severity, o.open]), [["high", true], ["info", false]]);
  assert.equal(al.identities[0].account, "svc-web");
  assert.equal(al.assets[0].mac, "005056AABB01");
  const v = fromDefenderVulns(JSON.parse(fx("defender-vulns.json")).value, machines, "mde", true);
  assert.deepEqual([v.obs[0].cves, v.obs[0].severity, v.obs[0].remediation], [["CVE-2026-1111"], "critical", "Install KB5099999"]);
});

test("asset matching prefers stable identifiers and flags uncertainty", () => {
  const db: Record<string, { id: number; names: string[] }[]> = {
    "fqdn:web01.example.test": [{ id: 1, names: ["web01.example.test", "web01"] }],
    "ip:10.0.0.5": [{ id: 1, names: ["web01"] }],
    "ip:10.0.0.9": [{ id: 2, names: ["db01"] }],
    "hostname:app01": [{ id: 3, names: ["app01"] }, { id: 4, names: ["app01"] }],
  };
  const look = (i: Ident) => db[`${i.kind}:${i.value}`] ?? [];
  const m1 = matchAsset(identsOf(emptyAsset({ ref: "x", fqdn: "WEB01.example.test.", ip: "10.0.0.99" }), "nessus"), look);
  assert.deepEqual([m1.assetId, m1.confidence, m1.review], [1, "high", false]);
  const m2 = matchAsset(identsOf(emptyAsset({ ref: "x", hostname: "web99", ip: "10.0.0.9" }), "nessus"), look);
  assert.equal(m2.assetId, null, "a reassigned IP with a different name is not merged");
  assert.equal(m2.review, true);
  const m3 = matchAsset(identsOf(emptyAsset({ ref: "x", ip: "10.0.0.9" }), "nessus"), look);
  assert.deepEqual([m3.assetId, m3.confidence, m3.review], [2, "low", true]);
  const m3b = matchAsset(identsOf(emptyAsset({ ref: "x", ip: "10.0.0.8" }), "nessus"), (i) => (i.kind === "ip" && i.value === "10.0.0.8" ? [{ id: 5, names: [] }] : []));
  assert.deepEqual([m3b.assetId, m3b.review], [5, false], "an address-only asset re-seen by address only is not re-flagged");
  const m4 = matchAsset(identsOf(emptyAsset({ ref: "x", hostname: "app01" }), "nessus"), look);
  assert.equal(m4.review, true);
  assert.match(m4.reason, /2 assets share it/);
  assert.equal(matchAsset(identsOf(emptyAsset({ ref: "x", hostname: "new01" }), "nessus"), look).assetId, null);
});

test("related ACAS sources count once; vulnerabilities group by CVE across tools", () => {
  const o = emptyObs({ type: "vulnerability", sourceId: "990002|445|tcp", title: "x", pluginId: "990002", port: 445, protocol: "tcp", cves: ["CVE-2026-1111"] });
  assert.equal(obsKey("nessus", 1, o), obsKey("tenable_sc", 1, o));
  assert.notEqual(obsKey("nessus", 1, o), obsKey("defender_endpoint", 1, o));
  const existing = (c: string) => (c === "CVE-2026-1111" ? "vuln|1|CVE-2026-1111" : null);
  const d = emptyObs({ type: "vulnerability", sourceId: "mde", title: "y", cves: ["CVE-2026-1111"] });
  assert.equal(findingKey(d, 1, "defender_endpoint", existing).key, "vuln|1|CVE-2026-1111");
  const alert = emptyObs({ type: "alert", sourceId: "a1", title: "z", cves: ["CVE-2026-1111"] });
  assert.match(findingKey(alert, 1, "defender_endpoint", existing).key, /^alert\|/, "an alert never merges into a vulnerability");
});

test("risk scoring is explained and separate from severity", () => {
  const r = riskScore({ severity: "high", kev: true, exploit: true, systemImpact: "High", internetFacing: null, overdueDays: 45, type: "vulnerability" });
  assert.equal(r.score, 55 + 20 + 10 + 4);
  assert.ok(r.why.some((w) => /KEV/.test(w)) && !r.why.some((w) => /Exploit available/.test(w)));
  assert.equal(riskScore({ severity: null, kev: false, exploit: null, systemImpact: null, internetFacing: null, overdueDays: null, type: "alert" }).score, 25);
  assert.ok(r.why.includes("Exposure unknown: the asset matches no inventory component"), "unknown exposure is said, not scored");
  const pub = riskScore({ severity: "medium", kev: false, exploit: null, systemImpact: null, internetFacing: true, criticalAsset: true, overdueDays: null, type: "vulnerability" });
  assert.deepEqual([pub.score, pub.why.slice(1)], [35 + 10 + 5, ["Public-facing asset (inventory): +10", "Critical asset (inventory): +5"]]);
  const internal = riskScore({ severity: "medium", kev: false, exploit: null, systemImpact: null, internetFacing: false, criticalAsset: false, overdueDays: null, type: "vulnerability" });
  assert.deepEqual([internal.score, internal.why.slice(1)], [35, ["Not public-facing (inventory): +0"]]);
});

test("status lifecycle never closes on silence", () => {
  assert.equal(nextStatus(null, ["open"], false), "Open");
  assert.equal(nextStatus("Open", ["unknown"], false), "Open", "a source that stopped reporting does not fix anything");
  assert.equal(nextStatus("Open", ["not detected", "resolved at source"], false), "Fixed - pending verification");
  assert.equal(nextStatus("Fixed - pending verification", ["not detected"], false), "Fixed - pending verification");
  assert.equal(nextStatus("Closed - verified", ["not detected"], false), "Closed - verified");
  assert.equal(nextStatus("Closed - verified", ["open"], false), "Open", "detected again reopens");
  assert.equal(nextStatus("Exception", ["open"], true), "Exception");
  assert.equal(nextStatus("Exception", ["open"], false), "Open", "an expired exception reopens");
  assert.equal(nextStatus("False positive", ["open"], false), "False positive");
});

test("catalog: every product has a path and an honest status", async () => {
  const { CATALOG, matrix, bestStatus } = await import("../src/lib/integ-catalog-core.ts");
  const keys = new Set<string>();
  for (const p of CATALOG) {
    assert.ok(!keys.has(p.key), `duplicate ${p.key}`); keys.add(p.key);
    assert.ok(p.paths.length > 0, p.key);
    for (const x of p.paths) if (x.status !== "planned" && x.method !== "Existing eMASS integration" && x.method !== "Through Tenable.sc repositories") assert.ok(x.impl, `${p.key}: a non-planned path names its implementation`);
  }
  const m = matrix();
  assert.equal(m.verified + m.awaiting + m.file + m.planned, m.total);
  assert.ok(CATALOG.length >= 110, `${CATALOG.length} products`);
  assert.equal(bestStatus(CATALOG.find((p) => p.key === "splunk_es")!), "awaiting", "built from the REST reference, not yet run against a live Splunk");
  assert.equal(bestStatus(CATALOG.find((p) => p.key === "tenable_sc")!), "verified");
});

test("merging assets re-keys observations and findings so the next report does not duplicate them", () => {
  const v = emptyObs({ type: "vulnerability", sourceId: "s", title: "x", pluginId: "990004", port: 0, protocol: "icmp" });
  const c = emptyObs({ type: "configuration", sourceId: "s", title: "x", stigRule: "SV-1" });
  const a = emptyObs({ type: "alert", sourceId: "4|1", title: "x" });
  for (const [o, p] of [[v, "nessus"], [c, "scc"], [a, "suricata"]] as const) {
    assert.equal(rekeyAsset(obsKey(p, 4, o), 4, 3, "obs"), obsKey(p, 3, o), `${p} observation key`);
    assert.equal(rekeyAsset(findingKey(o, 4, p, () => null).key, 4, 3, "finding"), findingKey(o, 3, p, () => null).key, `${p} finding key`);
  }
  assert.equal(rekeyAsset("vuln|5|CVE-1", 4, 3, "finding"), "vuln|5|CVE-1", "keys for other assets are left alone");
});

test("a configuration check that never failed is not a finding; once it fails, a later pass needs verification", () => {
  assert.equal(nextStatus("Open", ["resolved at source", "resolved at source"], false, true), "Not a finding");
  assert.equal(nextStatus("Not a finding", ["open"], false, true), "Open", "a failing result opens it");
  assert.equal(nextStatus("Open", ["resolved at source"], false, false), "Fixed - pending verification", "after it has been open, a pass waits for verification");
  assert.equal(nextStatus("Open", ["resolved at source", "unknown"], false, true), "Open", "a check not yet reviewed is not cleared");
  assert.equal(nextStatus("Open", ["not detected"], false, true), "Fixed - pending verification", "no longer reported is not the same as passed");
  assert.equal(nextStatus("False positive", ["resolved at source"], false, true), "False positive");
});

test("moving a record to another asset re-keys it, and keeps it unique when the target already has one", () => {
  assert.equal(movedKey("acas|4|990004|0|icmp", 4, 9, "obs", () => false, 7), "acas|9|990004|0|icmp");
  assert.equal(movedKey("acas|4|990004|0|icmp", 4, 9, "obs", (k) => k === "acas|9|990004|0|icmp", 7), "acas|9|990004|0|icmp|moved:7", "both records stay as evidence");
  assert.equal(movedKey("vuln|4|CVE-2026-1111", 4, 9, "finding", () => false, 3), "vuln|9|CVE-2026-1111");
  assert.equal(movedKey("alert|suricata|1:2|a|b", 4, 9, "finding", () => true, 3), "alert|suricata|1:2|a|b", "keys without an asset do not change");
});
