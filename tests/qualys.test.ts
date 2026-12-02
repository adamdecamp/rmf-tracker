import { test } from "node:test";
import assert from "node:assert/strict";
import { fromQualys, qualysDetections, qualysKnowledgeBase } from "../src/lib/integ-qualys-core.ts";

export const det = (hosts: string, warning = "") => `<?xml version="1.0" encoding="UTF-8" ?><HOST_LIST_VM_DETECTION_OUTPUT><RESPONSE><DATETIME>2026-11-30T00:00:00Z</DATETIME><HOST_LIST>${hosts}</HOST_LIST>${warning}</RESPONSE></HOST_LIST_VM_DETECTION_OUTPUT>`;
const host = `<HOST><ID>4203254</ID><IP>10.11.11.11</IP><TRACKING_METHOD>IP</TRACKING_METHOD><OS><![CDATA[Windows Server 2019]]></OS><DNS><![CDATA[srv01.vuln.example.test]]></DNS>
  <DNS_DATA><HOSTNAME><![CDATA[srv01]]></HOSTNAME><DOMAIN><![CDATA[vuln.example.test]]></DOMAIN><FQDN><![CDATA[srv01.vuln.example.test]]></FQDN></DNS_DATA><DETECTION_LIST>
  <DETECTION><QID>13361</QID><TYPE>Confirmed</TYPE><SEVERITY>4</SEVERITY><PORT>22</PORT><PROTOCOL>tcp</PROTOCOL><SSL>0</SSL><RESULTS><![CDATA[TEST result]]></RESULTS><STATUS>Active</STATUS><FIRST_FOUND_DATETIME>2026-10-01T00:00:00Z</FIRST_FOUND_DATETIME><LAST_FOUND_DATETIME>2026-11-29T00:00:00Z</LAST_FOUND_DATETIME><IS_IGNORED>0</IS_IGNORED><IS_DISABLED>0</IS_DISABLED></DETECTION>
  <DETECTION><QID>38469</QID><TYPE>Potential</TYPE><SEVERITY>2</SEVERITY><SSL>0</SSL><STATUS>Fixed</STATUS><LAST_FIXED_DATETIME>2026-11-28T00:00:00Z</LAST_FIXED_DATETIME><IS_IGNORED>1</IS_IGNORED><IS_DISABLED>0</IS_DISABLED></DETECTION>
  <DETECTION><QID>6</QID><TYPE>Info</TYPE><SEVERITY>1</SEVERITY><STATUS>Active</STATUS></DETECTION></DETECTION_LIST></HOST>`;
const kbXml = `<KNOWLEDGE_BASE_VULN_LIST_OUTPUT><RESPONSE><VULN_LIST><VULN><QID>13361</QID><SEVERITY_LEVEL>4</SEVERITY_LEVEL><TITLE><![CDATA[TEST SSH weak]]></TITLE><CVE_LIST><CVE><ID><![CDATA[CVE-2023-48795]]></ID></CVE></CVE_LIST>
  <DIAGNOSIS><![CDATA[<p>TEST diagnosis</p>]]></DIAGNOSIS><SOLUTION><![CDATA[TEST upgrade]]></SOLUTION><CVSS><BASE>5.0</BASE></CVSS><CVSS_V3><BASE>5.9</BASE></CVSS_V3></VULN></VULN_LIST></RESPONSE></KNOWLEDGE_BASE_VULN_LIST_OUTPUT>`;

test("Qualys: host and detections per the guide; Info left out; statuses, ignored kept for review; KnowledgeBase details; next batch URL", () => {
  const p = qualysDetections(det(host, "<WARNING><CODE>1980</CODE><TEXT>1000 record limit exceeded.</TEXT><URL><![CDATA[https://qualysapi.example.test/api/2.0/fo/asset/host/vm/detection/?action=list&id_min=4203255]]></URL></WARNING>"));
  assert.equal(p.next, "https://qualysapi.example.test/api/2.0/fo/asset/host/vm/detection/?action=list&id_min=4203255");
  const kb = qualysKnowledgeBase(kbXml);
  assert.deepEqual(kb.get("13361"), { title: "TEST SSH weak", severity: 4, cves: ["CVE-2023-48795"], cvss3: 5.9, cvss2: 5, diagnosis: "TEST diagnosis", solution: "TEST upgrade" });
  const b = fromQualys(p.hosts, kb, "TEST");
  assert.deepEqual([b.assets[0].ref, b.assets[0].ip, b.assets[0].fqdn, b.assets[0].hostname, b.assets[0].os], ["qualys:4203254", "10.11.11.11", "srv01.vuln.example.test", "srv01", "Windows Server 2019"]);
  assert.deepEqual(b.obs.map((o) => [o.pluginId, o.open, o.severity, o.port, o.reviewNeeded]), [["13361", true, "medium", 22, false], ["38469", false, "low", null, true]]);
  assert.deepEqual([b.obs[0].title, b.obs[0].cves, b.obs[0].cvss, b.obs[0].remediation, b.obs[1].title, b.obs[1].statusOrig, b.obs[1].confidence], ["TEST SSH weak", ["CVE-2023-48795"], 5.9, "TEST upgrade", "QID 38469", "Fixed, ignored in Qualys", "medium"]);
  assert.ok(b.warnings.some((w) => /1 information-gathered/.test(w)) && b.warnings.some((w) => /without KnowledgeBase details/.test(w)));
  assert.throws(() => qualysDetections("<SIMPLE_RETURN><RESPONSE><TEXT>Bad Login/Password</TEXT></RESPONSE></SIMPLE_RETURN>"), /Qualys: Bad Login\/Password/);
});
