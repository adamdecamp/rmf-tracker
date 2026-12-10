import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScanCsv, isScanCsv } from "../src/lib/scan-csv-core.ts";
import { parseCsv } from "../src/lib/table-core.ts";

const SC = `Plugin,Plugin Name,Family,Severity,IP Address,Protocol,Port,Exploit?,DNS Name,NetBIOS Name,Plugin Text,Synopsis,Solution,STIG Severity,CVSS V3 Base Score,CVE,Cross References,First Discovered,Last Observed,Check Type
"19506","Nessus Scan Information","Settings","Info","10.0.0.5","TCP","0","No","web01.example.test","WEB01","Credentialed checks : yes","","","","","","","Nov 1, 2026 08:00:00 EST","Nov 20, 2026 09:30:00 EST","remote"
"990003","TLS Version 1.0 Protocol Detection","Service detection","Medium","10.0.0.5","TCP","443","No","web01.example.test","WEB01","TLSv1 is enabled","Old TLS","Disable TLS 1.0","II","6.5","","","Oct 15, 2026 08:00:00 EST","Nov 20, 2026 09:30:00 EST","remote"
"990002","Windows Security Update","Windows : Microsoft Bulletins","Critical","10.0.0.5","TCP","445","Yes","web01.example.test","WEB01","KB missing","Patch","Apply patch","I","9.8","CVE-2026-1111, CVE-2026-2222","IAVA #2026-A-0042, MSKB #5000","Nov 3, 2026 08:00:00 EST","Nov 20, 2026 09:30:00 EST","local"
"22964","Service Detection","Service detection","Info","10.0.0.6","TCP","22","No","db01.example.test","","ssh","","","","","","","Nov 2, 2026","Nov 19, 2026","remote"
"57582","SSL Self-Signed Certificate","General","Low","10.0.0.6","TCP","5432","No","db01.example.test","","","","","III","","","","Nov 2, 2026","Nov 19, 2026","remote"
`;

test("Tenable.sc vulnerability detail export", () => {
  const rows = parseCsv(SC);
  assert.ok(isScanCsv(rows[0]));
  const s = parseScanCsv(rows, "acas-export.csv");
  assert.equal(s.hosts.length, 2);
  const [web, db] = s.hosts;
  assert.deepEqual([web.name, web.ip, web.fqdn, web.netbios, web.credentialed, web.info, web.vulns.length], ["web01.example.test", "10.0.0.5", "web01.example.test", "WEB01", true, 1, 2]);
  assert.equal(web.end, new Date("2026-11-20T14:30:00Z").toISOString(), "EST converted");
  assert.equal(web.start, new Date("2026-10-15T13:00:00Z").toISOString(), "earliest first discovered");
  const crit = web.vulns.find((v) => v.pluginId === 990002)!;
  assert.deepEqual([crit.severity, crit.cat, crit.cves, crit.iavm, crit.cvss3, crit.exploit, crit.port], [4, "high", ["CVE-2026-1111", "CVE-2026-2222"], ["2026-A-0042"], 9.8, true, 445]);
  assert.equal(web.vulns.find((v) => v.pluginId === 990003)!.cat, "medium", "STIG severity II");
  assert.deepEqual(web.ports.map((p) => `${p.protocol}/${p.port}`).sort(), ["TCP/443", "TCP/445"]);
  assert.deepEqual([db.credentialed, db.vulns[0].cat, db.ports.length], [false, "low", 2]);
  assert.match(s.warnings[0], /1 host\(s\) have no Nessus Scan Information/);
});

test("Nessus CSV export layout and errors", () => {
  const rows = parseCsv(`Plugin ID,CVE,CVSS v3.0 Base Score,Risk,Host,Protocol,Port,Name,Synopsis,Solution,Plugin Output
"10863","","","None","10.0.0.7","tcp","443","SSL Certificate Information","","",""
"51192","","6.4","Medium","10.0.0.7","tcp","443","SSL Certificate Cannot Be Trusted","Untrusted","Fix chain","CN=x"
`);
  const s = parseScanCsv(rows, "nessus.csv");
  assert.deepEqual([s.hosts[0].name, s.hosts[0].info, s.hosts[0].vulns[0].severity, s.hosts[0].vulns[0].cvss3], ["10.0.0.7", 1, 2, 6.4]);
  assert.match(s.warnings.join(" "), /Last Observed.*import time/);
  assert.throws(() => parseScanCsv(parseCsv("Name,Value\na,b"), "x.csv"), /Not a vulnerability export/);
});

test("Nessus CSV: one row per CVE is one finding with all its CVEs", () => {
  const rows = parseCsv(`Plugin ID,CVE,CVSS v3.0 Base Score,Risk,Host,Protocol,Port,Name,Synopsis,Solution,Plugin Output,See Also
"156032","CVE-2021-44228","10.0","Critical","10.0.0.7","tcp","8080","Log4Shell","","Upgrade","","IAVA #2021-A-0573"
"156032","CVE-2021-45046","10.0","Critical","10.0.0.7","tcp","8080","Log4Shell","","Upgrade","",""
"156032","CVE-2021-44228","10.0","Critical","10.0.0.7","tcp","8443","Log4Shell","","Upgrade","",""
"10863","","","None","10.0.0.7","tcp","443","SSL Certificate Information","","",""
"10863","","","None","10.0.0.7","tcp","443","SSL Certificate Information","","",""
`);
  const h = parseScanCsv(rows, "nessus.csv").hosts[0];
  assert.deepEqual(h.vulns.map((v) => [v.pluginId, v.port, v.cves]), [
    [156032, 8080, ["CVE-2021-44228", "CVE-2021-45046"]],
    [156032, 8443, ["CVE-2021-44228"]],
  ], "the same plugin on another port stays a separate finding");
  assert.equal(h.info, 1);
});
