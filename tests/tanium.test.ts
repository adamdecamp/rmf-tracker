// Tanium Gateway responses, sanitized and hand-written in the shape of the examples in Tanium's Gateway User Guide
// (Reference: Gateway examples), not real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromTanium, taniumPage, taniumQuery } from "../src/lib/integ-tanium-core.ts";

const page = {
  data: { endpoints: {
    edges: [
      { node: { id: "101", computerID: "1234567890", name: "ws01", ipAddress: "192.0.2.10", domainName: "example.test", os: { name: "Windows 11 Enterprise", platform: "Windows" },
        compliance: {
          complianceFindings: [
            { category: "Fail", excepted: false, firstFoundDate: "2026-11-01", id: "STIG;1;P;T;xccdf_mil.disa.stig_rule_SV-253256r1_rule", lastScanDate: "2026-11-29", profile: "P", rule: "Example rule", ruleId: "xccdf_mil.disa.stig_rule_SV-253256r1_rule", standard: "Example STIG", standardVersion: "1", state: "fail" },
            { category: "Error", excepted: false, id: "E1", ruleId: "r-err", rule: "Errored rule", state: "error" },
            { category: "Fail", excepted: true, id: "X1", ruleId: "r-ex", rule: "Excepted rule", state: "fail" },
            { category: "Health Check", id: "H1", ruleId: "hc", state: "error" },
          ],
          cveFindings: [
            { cveId: "CVE-2025-24990", cvssScoreV3: 7.8, severityV3: "High", excepted: false, firstFound: "2025-10-30", lastFound: "2026-11-29", isCisaKev: true, cisaDueDate: "2025-11-04", cisaRequiredAction: "Apply mitigations per vendor instructions.", detectedProducts: ["Windows"], summary: "Example." },
            { cveId: "CVE-2022-1966", cvssScoreV3: null, severityV3: "Unscored", excepted: false, firstFound: "2024-07-03", lastFound: "2026-11-29", isCisaKev: false, detectedProducts: ["kernel"] },
          ] } } },
      { node: { id: "102", computerID: "3216549870", name: "srv02.example.test", ipAddress: "[no results]", domainName: "(none)", os: { name: "TSE-Error: Unknown" } } },
    ],
    pageInfo: { hasNextPage: true, endCursor: "NTc2NTM4MDoxOQ==" },
  } },
};

test("Tanium Gateway: endpoints as assets, failed rules open, Error and excepted for review, health checks skipped, CVEs with KEV", () => {
  const p = taniumPage(page);
  assert.equal(p.hasNext, true); assert.equal(p.endCursor, "NTc2NTM4MDoxOQ==");
  const b = fromTanium(p.nodes, "t");
  assert.deepEqual(b.assets.map((a) => [a.ref, a.hostname, a.fqdn, a.ip, a.agentId, a.os]), [["tanium:101", "ws01", "ws01.example.test", "192.0.2.10", "1234567890", "Windows 11 Enterprise"], ["tanium:102", "srv02", "srv02.example.test", null, "3216549870", null]]);
  assert.deepEqual(b.obs.map((o) => [o.type, o.sourceId, o.open, o.reviewNeeded, o.severity]), [
    ["configuration", "101|STIG;1;P;T;xccdf_mil.disa.stig_rule_SV-253256r1_rule", true, false, "medium"],
    ["configuration", "101|E1", null, true, null],
    ["configuration", "101|X1", null, true, null],
    ["vulnerability", "101|CVE-2025-24990", true, false, "high"],
    ["vulnerability", "101|CVE-2022-1966", true, false, null],
  ]);
  assert.equal(b.obs[0].stigRule, "SV-253256"); assert.equal(b.obs[3].exploit, true); assert.equal(b.obs[3].cvss, 7.8);
  assert.deepEqual(b.coverage, []);
  for (const re of [/1 compliance rule\(s\) that Tanium couldn't evaluate/, /1 finding\(s\) excepted/, /1 Comply health check/, /1 CVE\(s\) Tanium reports as Unscored/, /1 CVE finding\(s\) in CISA/, /nothing is marked not detected/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
});

test("Tanium Gateway: query includes Comply fields only when asked; errors raised", () => {
  assert.doesNotMatch(taniumQuery({ compliance: false, cves: false }), /compliance/);
  assert.match(taniumQuery({ compliance: true, cves: false }), /compliance \{ complianceFindings \{/);
  assert.doesNotMatch(taniumQuery({ compliance: true, cves: false }), /cveFindings/);
  assert.match(taniumQuery({ compliance: false, cves: true }), /\$after: Cursor/);
  assert.throws(() => taniumPage({ errors: [{ message: "Cannot query field \"compliance\"" }] }), /Tanium Gateway: Cannot query field/);
  assert.throws(() => taniumPage({ data: {} }), /Expecting a Tanium Gateway endpoints response/);
});
