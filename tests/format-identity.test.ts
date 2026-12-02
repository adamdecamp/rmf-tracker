import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFormat } from "../src/lib/format-detect-core.ts";
import { identityOf, fromCefLeef } from "../src/lib/integ-cef-core.ts";
import { parseFindingFilter } from "../src/lib/integ-core.ts";

const B = (s: string) => Buffer.from(s);

test("format and version from the content, not the file name", () => {
  assert.equal(detectFormat("x.xml", B('<?xml version="1.0"?><NessusClientData_v2>')), "Nessus v2 (.nessus)");
  assert.equal(detectFormat("x.xml", B('<Benchmark xmlns="http://checklists.nist.gov/xccdf/1.2"><TestResult/>')), "XCCDF 1.2 results");
  assert.equal(detectFormat("x.xml", B('<nmaprun scanner="nmap" version="7.94">')), "Nmap XML (Nmap 7.94)");
  assert.equal(detectFormat("a.json", B('{"version":"2.1.0","runs":[]}')), "SARIF 2.1.0");
  assert.equal(detectFormat("a.json", B('{"Findings":[{"SchemaVersion":"2018-10-08"}]}')), "AWS Security Finding Format 2018-10-08");
  assert.equal(detectFormat("a.json", B('{"@programName":"ZAP","@version":"2.15.0","site":[]}')), "OWASP ZAP JSON report 2.15.0");
  assert.equal(detectFormat("a.json", B('{"type":"bundle","objects":[{"spec_version":"2.1"}]}')), "STIX 2.1 bundle");
  assert.equal(detectFormat("e.log", B('{"event_type":"alert"}\n{"event_type":"flow"}')), "Suricata EVE JSON lines");
  assert.equal(detectFormat("e.log", B("<134>x CEF:0|a|b|1|s|n|5|\nLEEF:2.0|a|b|1|e|^|x=1")), "CEF:0, LEEF:2.0 event log");
  assert.equal(detectFormat("n.log", B("#separator \\x09\n#path\tnotice\n#fields\tts\tnote")), "Zeek tab-separated log (notice)");
  assert.equal(detectFormat("findings.nessus", B("PK\x03\x04rest")), "ZIP archive", "a renamed archive is still a ZIP");
  assert.equal(detectFormat("x.bin", B("hello")), "Unrecognized");
});

test("accounts from events: DOMAIN\\user, user@domain and plain names; placeholders ignored", () => {
  assert.deepEqual(identityOf("CORP\\pat"), { ref: "u:corp\\pat", account: "pat", domain: "CORP", upn: null });
  assert.deepEqual(identityOf("pat@corp.test"), { ref: "u:pat@corp.test", account: "pat", domain: "corp.test", upn: "pat@corp.test" });
  assert.deepEqual(identityOf("svc_backup"), { ref: "u:svc_backup", account: "svc_backup", domain: null, upn: null });
  assert.equal(identityOf("-"), null); assert.equal(identityOf(undefined), null);
});

test("CEF and LEEF events carry their account; the same event for two accounts is two alerts", () => {
  const l = (u: string) => `LEEF:1.0|Example Co|Example NAC|2.0|AUTH-FAIL|cat=Authentication\tsev=5\tsrc=10.9.8.7\tdst=10.1.1.1\tusrName=${u}`;
  const [b] = fromCefLeef([l("CORP\\pat"), l("CORP\\pat"), l("CORP\\lee")].join("\n"), "auth.log");
  assert.equal(b.batch.identities.length, 2); assert.equal(b.batch.obs.length, 2);
  assert.equal(b.batch.obs.find((o) => o.identityRef === "u:corp\\pat")!.raw.occurrences, 2);
  assert.equal(parseFindingFilter((k) => ({ identity: "5" } as Record<string, string>)[k], 1).identity, 5);
});

test("an XML document that mentions CEF in its text is still XML", () => {
  assert.equal(detectFormat("r.xml", Buffer.from('<?xml version="1.0"?>\n<report><note>forward as CEF:0 later</note></report>')), "XML (unrecognized)");
  assert.equal(detectFormat("s.log", Buffer.from("Nov 30 10:00:00 fw01 CEF:1|a|b|1|s|n|5|")), "CEF:1 event log");
});
