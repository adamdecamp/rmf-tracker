import { test } from "node:test";
import assert from "node:assert/strict";
import { fromGithubAlerts, ghAlerts } from "../src/lib/integ-github-core.ts";

const repo = { full_name: "example-org/web-app" };

test("GitHub alerts: code scanning, Dependabot and secret scanning as findings on the repository; secrets never kept", () => {
  const code = fromGithubAlerts("code", ghAlerts([{ number: 7, state: "open", created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-02T00:00:00Z", html_url: "https://github.test/a/7", repository: repo,
    rule: { id: "js/sql-injection", description: "TEST SQL injection", severity: "error", security_severity_level: "high", tags: ["security", "external/cwe/cwe-089"] }, tool: { name: "CodeQL", version: "2.20" },
    most_recent_instance: { ref: "refs/heads/main", location: { path: "src/db.js", start_line: 42 } } }, { number: 8, state: "dismissed", dismissed_reason: "false positive", repository: repo, rule: { id: "x", severity: "warning" } }]), "TEST");
  assert.deepEqual([code.assets[0].ref, code.assets[0].kind, code.assets[0].appId], ["github:example-org/web-app", "application", "example-org/web-app"]);
  assert.deepEqual(code.obs.map((o) => [o.severity, o.open, o.cwes]), [["high", true, ["CWE-89"]], ["low", false, []]]);
  assert.match(code.obs[0].description, /Location: src\/db\.js:42/); assert.equal(code.obs[1].statusOrig, "dismissed, false positive");
  const dep = fromGithubAlerts("dependabot", ghAlerts([{ number: 3, state: "open", repository: repo, dependency: { package: { ecosystem: "npm", name: "lodash" }, manifest_path: "package-lock.json", scope: "runtime" },
    security_advisory: { ghsa_id: "GHSA-xxxx", cve_id: "CVE-2021-23337", summary: "TEST command injection", severity: "high", cvss_severities: { cvss_v3: { score: 7.2 } }, identifiers: [{ type: "CVE", value: "CVE-2021-23337" }], cwes: [{ cwe_id: "CWE-77" }] },
    security_vulnerability: { severity: "high", vulnerable_version_range: "< 4.17.21", first_patched_version: { identifier: "4.17.21" } } }]), "TEST");
  assert.deepEqual([dep.obs[0].cves, dep.obs[0].cvss, dep.obs[0].severity, dep.obs[0].remediation, dep.obs[0].cwes], [["CVE-2021-23337"], 7.2, "high", "Upgrade lodash to 4.17.21 or later.", ["CWE-77"]]);
  const sec = fromGithubAlerts("secret", ghAlerts([{ number: 1, state: "open", repository: repo, secret_type: "github_personal_access_token", secret_type_display_name: "GitHub Personal Access Token", secret: "ghp_TESTSECRETVALUE", validity: "active" },
    { number: 2, state: "resolved", resolution: "revoked", repository: repo, secret_type: "aws_access_key_id", validity: "inactive", secret: "AKIATESTSECRET" }]), "TEST");
  assert.deepEqual(sec.obs.map((o) => [o.severity, o.open]), [["high", true], ["medium", false]]);
  assert.ok(!JSON.stringify(sec).includes("TESTSECRET"), "no secret value anywhere in what is stored");
  assert.throws(() => ghAlerts({}), /JSON array of alerts/);
});
