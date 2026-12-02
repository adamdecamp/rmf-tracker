import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMapped, readRecords, mappedSeverity, parseSevValues } from "../src/lib/integ-mapped-core.ts";

const csv = [
  "Finding ID,Title,Sev,Asset,IP Address,CVEs,Port,State,First Detected,Last Detected,Fix",
  'Q-100,"OpenSSL vulnerable, upgrade",4,web01.example.test,10.0.0.5,"CVE-2026-1111, CVE-2026-2222",443,Active,2026-11-01,2026-11-20,Upgrade OpenSSL',
  "Q-101,Weak cipher,Medium,10.0.0.9,,,22,Fixed,2026-10-01,2026-11-01,",
  "Q-102,,High,db01,,,,Active,,,",
  "Q-103,Odd scale,9,db01,,,,Reopened,,,",
].join("\n");
const cfg = { type: "vulnerability", title: "title", severity: "SEV", sevValues: "4=critical", host: "Asset", ip: "IP Address", cve: "CVEs", port: "Port", id: "Finding ID",
  status: "State", openValues: "Active, Reopened", closedValues: "Fixed", firstSeen: "First Detected", lastSeen: "Last Detected", remediation: "Fix" };

test("a mapped CSV export becomes findings, with case-insensitive columns and conservative severities", () => {
  const b = fromMapped(csv, "export.csv", cfg, "export.csv");
  assert.equal(b.obs.length, 3, "a record without a title is skipped");
  const [a, w, odd] = b.obs;
  assert.deepEqual([a.sourceId, a.title, a.severity, a.severityOrig, a.cves, a.port, a.open, a.firstSeen, a.remediation, a.assetRef], ["Q-100", "OpenSSL vulnerable, upgrade", "critical", "4", ["CVE-2026-1111", "CVE-2026-2222"], 443, true, "2026-11-01T00:00:00.000Z", "Upgrade OpenSSL", "web01.example.test"]);
  assert.deepEqual([w.severity, w.open, w.assetRef], ["medium", false, "10.0.0.9"], "a host column holding an IP is the address");
  assert.deepEqual([odd.severity, odd.open], [null, true], "an unmapped integer stays unknown; Reopened is open");
  const web = b.assets.find((x) => x.ref === "web01.example.test")!;
  assert.deepEqual([web.fqdn, web.hostname, web.ip], ["web01.example.test", "web01", "10.0.0.5"], "a dotted host value is a fully qualified name");
  assert.deepEqual(b.coverage, [], "a mapped export never claims what was re-checked");
  assert.ok(b.warnings.some((x) => /1 record\(s\) without a title/.test(x)) && b.warnings.some((x) => /1 severity value\(s\) were not recognized/.test(x)));
  assert.equal(b.obs[0].confidence, "medium");
});

test("missing columns are named with the columns the file has", () => {
  assert.throws(() => fromMapped(csv, "x.csv", { ...cfg, title: "Name" }, "x"), /the title column "Name" is not in the file\. Its columns are: Finding ID, Title, Sev/);
  assert.throws(() => fromMapped(csv, "x.csv", { severity: "Sev" }, "x"), /at least the column that holds each record's title/);
  const b = fromMapped(csv, "x.csv", { ...cfg, protocol: "Proto" }, "x");
  assert.ok(b.warnings.some((x) => /Mapped column\(s\) not in the file: Proto/.test(x)));
  assert.throws(() => parseSevValues("4=urgent"), /"urgent" is not one of critical/);
  assert.throws(() => parseSevValues("four"), /is not "value=level"/);
});

test("JSON arrays, wrapped arrays and JSON lines, with dotted paths into nested objects", () => {
  const rows = [{ id: "a1", rule: { name: "Suspicious login", severity: "High" }, device: { hostname: "WEB01", ip: "10.0.0.5" }, tags: ["x", "y"], seen: "2026-11-27T10:00:00Z" }];
  const alertCfg = { type: "alert", title: "rule.name", severity: "rule.severity", host: "device.hostname", ip: "device.ip", id: "id", firstSeen: "seen" };
  for (const text of [JSON.stringify(rows), JSON.stringify({ meta: { n: 1 }, results: rows }), rows.map((r) => JSON.stringify(r)).join("\n")]) {
    const b = fromMapped(text, "alerts.json", alertCfg, "alerts.json");
    const o = b.obs[0];
    assert.deepEqual([o.type, o.title, o.severity, o.open, o.detectedAt, o.assetRef], ["alert", "Suspicious login", "high", null, "2026-11-27T10:00:00.000Z", "web01"], "alerts have no open state");
  }
  assert.equal(readRecords("a.json", JSON.stringify(rows)).rows[0].tags, "x; y");
  assert.match(fromMapped(JSON.stringify({ results: rows }), "a.json", alertCfg, "a").warnings[0], /^Records read from the "results" array\.$/);
});

test("severities recognized without a map, and the map wins", () => {
  assert.deepEqual(["Critical", "HIGH", "moderate", "Low", "informational", "CAT I", "cat ii", "CAT III", "9.8", "4.3", "0.0", "4", "Important"].map((v) => mappedSeverity(v, {})),
    ["critical", "high", "medium", "low", "info", "high", "medium", "low", "critical", "medium", "info", null, null]);
  assert.equal(mappedSeverity("Important", parseSevValues("important=high")), "high");
});

test("configuration exports carry STIG rules and CCIs", () => {
  const text = "Rule,Check,Result,CCIs\nSV-900001r2_rule,FIPS mode,Open,CCI-002450 CCI-000366\n";
  const o = fromMapped(text, "c.csv", { type: "configuration", title: "Check", stigRule: "Rule", cci: "CCIs", status: "Result", openValues: "Open", closedValues: "NotAFinding" }, "c").obs[0];
  assert.deepEqual([o.type, o.stigRule, o.ccis, o.open], ["configuration", "SV-900001", ["CCI-002450", "CCI-000366"], true]);
});

test("columns no mapping reads are named in the import result", () => {
  const b = fromMapped("Title,Host,Severity,Ticket,Owner Team\nTEST one,web01,High,T-1,Ops\n", "x.csv", { title: "Title", host: "Host", severity: "Severity" } as never, "x.csv");
  assert.ok(b.warnings.some((w) => /2 column\(s\) not mapped.*Ticket, Owner Team/.test(w)));
  assert.equal(b.obs[0].raw.Ticket, "T-1");
});
