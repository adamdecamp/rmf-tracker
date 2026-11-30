import { test } from "node:test";
import assert from "node:assert/strict";
import { zeekRecords, fromZeekNotice, fromAsff, asffControls, asffProduct, fromZapJson } from "../src/lib/integ-formats-core.ts";

// Sanitized, hand-written samples shaped per each format's documentation (documentation addresses only).
const ZEEK_TSV = [
  "#separator \\x09", "#set_separator\t,", "#empty_field\t(empty)", "#unset_field\t-", "#path\tnotice",
  "#fields\tts\tuid\tid.orig_h\tid.orig_p\tid.resp_h\tid.resp_p\tproto\tnote\tmsg\tsub\tsrc\tdst\tp\tactions",
  "#types\ttime\tstring\taddr\tport\taddr\tport\tenum\tenum\tstring\tstring\taddr\taddr\tport\tset[enum]",
  "1764496800.000000\t-\t-\t-\t-\t-\t-\tScan::Port_Scan\t198.51.100.7 scanned at least 15 unique ports of host 10.1.2.3 in 0m2s\tlocal\t198.51.100.7\t10.1.2.3\t-\tNotice::ACTION_LOG",
  "1764500400.000000\t-\t-\t-\t-\t-\t-\tScan::Port_Scan\tagain\tlocal\t198.51.100.7\t10.1.2.3\t-\tNotice::ACTION_LOG",
  "#close\t2026-11-30-11-00-00",
].join("\n");
const ZEEK_JSON = '{"ts":1764496800.0,"uid":"C1","id.orig_h":"10.9.8.7","id.orig_p":50000,"id.resp_h":"203.0.113.5","id.resp_p":443,"proto":"tcp","note":"SSL::Invalid_Server_Cert","msg":"TEST cert","actions":["Notice::ACTION_LOG"]}\n{"ts":1764496801.0,"uid":"C2"}';

test("Zeek notice.log: TSV with its headers, and JSON; repeats grouped; the internal end is the asset; no severity", () => {
  const r = zeekRecords(ZEEK_TSV);
  assert.equal(r.rows.length, 2); assert.equal(r.rows[0]["id.orig_h"], null, "- is unset"); assert.equal(r.rows[0].note, "Scan::Port_Scan");
  const b = fromZeekNotice(ZEEK_TSV, "notice.log");
  assert.equal(b.obs.length, 1); assert.equal(b.obs[0].raw.occurrences, 2); assert.equal(b.obs[0].assetRef, "10.1.2.3"); assert.equal(b.obs[0].severity, null);
  assert.equal(b.obs[0].firstSeen, "2025-11-30T10:00:00.000Z"); assert.equal(b.obs[0].lastSeen, "2025-11-30T11:00:00.000Z");
  const j = fromZeekNotice(ZEEK_JSON, "notice.json");
  assert.equal(j.obs[0].assetRef, "10.9.8.7", "outbound to the internet: the internal source"); assert.equal(j.obs[0].port, 443);
  assert.deepEqual(j.obs[0].raw.actions, "Notice::ACTION_LOG");
  assert.ok(j.warnings.some((w) => /without a note/.test(w)));
  assert.throws(() => fromZeekNotice('{"ts":1,"uid":"x"}', "conn.log"), /not a Zeek notice.log/);
});

const ASFF = JSON.stringify({ Findings: [
  { SchemaVersion: "2018-10-08", Id: "arn:aws:securityhub:us-east-1:111122223333:security-control/EC2.2/finding/test-1", ProductArn: "arn:aws:securityhub:us-east-1::product/aws/securityhub",
    ProductName: "Security Hub", GeneratorId: "security-control/EC2.2", AwsAccountId: "111122223333", Types: ["Software and Configuration Checks/Industry and Regulatory Standards"],
    CreatedAt: "2026-11-01T00:00:00.000Z", UpdatedAt: "2026-11-29T00:00:00.000Z", Severity: { Label: "MEDIUM", Original: "MEDIUM" }, Title: "TEST default security group allows traffic",
    Description: "TEST", Remediation: { Recommendation: { Text: "Restrict the group", Url: "https://docs.example.test/ec2-2" } },
    Resources: [{ Type: "AwsEc2SecurityGroup", Id: "arn:aws:ec2:us-east-1:111122223333:security-group/sg-0test", Region: "us-east-1" }],
    Compliance: { Status: "FAILED", SecurityControlId: "EC2.2", RelatedRequirements: ["NIST.800-53.r5 AC-4", "NIST.800-53.r5 AC-4(21)", "NIST.800-53.r5 SC-7(11)", "PCI DSS v3.2.1/1.2.1"] },
    Workflow: { Status: "NEW" }, RecordState: "ACTIVE" },
  { SchemaVersion: "2018-10-08", Id: "arn:aws:inspector2:us-east-1:111122223333:finding/test-2", ProductArn: "arn:aws:securityhub:us-east-1::product/aws/inspector", ProductName: "Inspector",
    AwsAccountId: "111122223333", Types: ["Software and Configuration Checks/Vulnerabilities/CVE"], CreatedAt: "2026-11-02T00:00:00.000Z", UpdatedAt: "2026-11-29T00:00:00.000Z",
    Severity: { Label: "HIGH" }, Title: "TEST CVE-2026-0001 - examplelib", Description: "TEST",
    Resources: [{ Type: "AwsEc2Instance", Id: "arn:aws:ec2:us-east-1:111122223333:instance/i-0test", Details: { AwsEc2Instance: { IpV4Addresses: ["10.0.1.20"], PrivateDnsName: "ip-10-0-1-20.ec2.internal" } } }],
    Vulnerabilities: [{ Id: "CVE-2026-0001", Cvss: [{ Version: "3.1", BaseScore: 7.5 }] }], Workflow: { Status: "NEW" }, RecordState: "ACTIVE" },
  { SchemaVersion: "2018-10-08", Id: "test-3", ProductName: "GuardDuty", Title: "TEST recon", Types: ["TTPs/Discovery/Recon:EC2-PortProbeUnprotectedPort"], Severity: { Label: "LOW" }, RecordState: "ARCHIVED",
    Resources: [{ Type: "AwsEc2Instance", Id: "arn:aws:ec2:us-east-1:111122223333:instance/i-0test" }] },
  { Title: "no id" },
] });

test("ASFF: one source per product, types, severity, CVEs, controls, open state, the EC2 instance as a host", () => {
  const out = fromAsff(ASFF, "findings.json");
  assert.deepEqual(out.map((o) => o.product).sort(), ["aws_guardduty", "aws_inspector", "aws_security_hub"]);
  const hub = out.find((o) => o.product === "aws_security_hub")!.batch.obs[0];
  assert.equal(hub.type, "configuration"); assert.equal(hub.severity, "medium"); assert.equal(hub.open, true);
  assert.deepEqual(hub.controls, ["ac-4", "ac-4.21", "sc-7.11"]); assert.match(hub.remediation!, /Restrict the group https/);
  const insp = out.find((o) => o.product === "aws_inspector")!.batch;
  assert.equal(insp.obs[0].type, "vulnerability"); assert.deepEqual(insp.obs[0].cves, ["CVE-2026-0001"]); assert.equal(insp.obs[0].cvss, 7.5);
  assert.equal(insp.assets[0].kind, "host"); assert.equal(insp.assets[0].ip, "10.0.1.20"); assert.equal(insp.assets[0].fqdn, "ip-10-0-1-20.ec2.internal");
  const gd = out.find((o) => o.product === "aws_guardduty")!.batch;
  assert.equal(gd.obs[0].type, "alert"); assert.equal(gd.obs[0].open, false, "ARCHIVED is not open");
  assert.ok(out.some((o) => o.batch.warnings.some((w) => /1 finding\(s\) without an Id or Title/.test(w))));
  assert.throws(() => fromAsff('{"x":1}', "f"), /No ASFF findings/);
  assert.deepEqual(asffControls(["NIST.800-53.r5 CM-7(2)", "NIST.800-53.r4 AC-1", "junk"]), ["cm-7.2"]);
  assert.equal(asffProduct({ ProductArn: "arn:aws:securityhub:us-east-1::product/aws/guardduty" }), "aws_guardduty");
});

const ZAP = JSON.stringify({ "@programName": "ZAP", "@version": "2.15.0", "@generated": "Sat, 29 Nov 2026 10:00:00", site: [{ "@name": "https://app.example.test", "@host": "app.example.test", "@port": "443", "@ssl": "true",
  alerts: [
    { pluginid: "10038", alertRef: "10038-1", alert: "TEST Content Security Policy Header Not Set", riskcode: "2", confidence: "3", riskdesc: "Medium (High)", desc: "<p>TEST &amp; more</p>",
      instances: [{ uri: "https://app.example.test/", method: "GET", param: "", evidence: "" }], count: "1", solution: "<p>Set the header</p>", cweid: "693", wascid: "15" },
    { pluginid: "1", alert: "TEST false positive", riskcode: "3", confidence: "0" },
    { pluginid: "10021", alert: "TEST info", riskcode: "0", confidence: "1", cweid: "-1" },
  ] }] });

test("ZAP JSON report: alerts per site, risk to severity, CWE, HTML stripped, false positives skipped, no coverage", () => {
  const b = fromZapJson(ZAP, "zap.json");
  assert.equal(b.assets[0].kind, "application"); assert.equal(b.assets[0].appId, "https://app.example.test");
  assert.equal(b.obs.length, 2);
  const [csp, info] = b.obs;
  assert.equal(csp.severity, "medium"); assert.deepEqual(csp.cwes, ["CWE-693"]); assert.match(csp.description, /^TEST & more Affected: GET https/); assert.equal(csp.remediation, "Set the header"); assert.equal(csp.confidence, "high");
  assert.equal(info.severity, "info"); assert.deepEqual(info.cwes, []); assert.equal(info.confidence, "low");
  assert.deepEqual(b.coverage, []); assert.ok(b.warnings.some((w) => /1 alert\(s\) marked false positive/.test(w)));
  assert.throws(() => fromZapJson("{}", "x"), /No "site" list/);
});

test("Zeek: a JSON record missing optional fields gives nulls, never undefined (they are stored)", () => {
  const o = fromZeekNotice('{"ts":1764496800.0,"note":"Scan::Port_Scan","msg":"x","src":"198.51.100.7","dst":"10.1.2.3"}', "n").obs[0];
  for (const [k, v] of Object.entries(o)) assert.notEqual(v, undefined, k);
  assert.equal(o.statusOrig, null); assert.equal(o.protocol, null);
});

test("ASFF and ZAP: no observation or asset field is undefined", () => {
  const all = [...fromAsff(ASFF, "f").flatMap((p) => [...p.batch.obs, ...p.batch.assets]), ...(() => { const b = fromZapJson(ZAP, "z"); return [...b.obs, ...b.assets]; })()];
  for (const x of all) for (const [k, v] of Object.entries(x)) assert.notEqual(v, undefined, k);
});
