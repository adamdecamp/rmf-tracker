// SonarQube api/issues/search responses, sanitized and hand-written in the shape of SonarQube Cloud's published
// response example (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSonarIssues, sonarIssuesPage, sonarProjectKeys } from "../src/lib/integ-sonar-core.ts";

const issue = (key: string, status: string, sev: string, o: Record<string, unknown> = {}) => ({ key, project: "test:app", component: "test:app:src/Login.java", rule: "javasecurity:S3649", message: `TEST message ${key}`, line: 42,
  issueStatus: status, creationDate: "2026-11-01T10:00:00+0100", updateDate: "2026-11-20T10:00:00+0100", tags: ["cwe"], impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }, { softwareQuality: "SECURITY", severity: sev }], ...o });

test("SonarQube issues: project as application asset, security impact severity, statuses, decisions kept for review", () => {
  const p = sonarIssuesPage({ paging: { pageIndex: 1, pageSize: 500, total: 5 }, issues: [issue("i1", "OPEN", "BLOCKER"), issue("i2", "CONFIRMED", "MEDIUM"), issue("i3", "FIXED", "HIGH"), issue("i4", "ACCEPTED", "HIGH"), { key: "i5" }],
    components: [{ key: "test:app:src/Login.java", path: "src/Login.java", qualifier: "FIL" }] });
  assert.equal(p.total, 5);
  const b = fromSonarIssues(p.issues, p.components, "sonar", { complete: ["test:app", "test:empty"] });
  assert.deepEqual(b.assets.map((a) => [a.ref, a.kind, a.appId]), [["sonar:test:app", "application", "test:app"], ["sonar:test:empty", "application", "test:empty"]]);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open, o.severity, o.reviewNeeded]), [["i1", true, "critical", false], ["i2", true, "medium", false], ["i3", false, "high", false], ["i4", null, "high", true]]);
  assert.equal(b.obs[0].description, "Rule javasecurity:S3649 in src/Login.java, line 42. Tags: cwe.");
  assert.equal(b.obs[0].firstSeen, "2026-11-01T09:00:00.000Z"); assert.equal(b.obs[0].pluginId, "javasecurity:S3649");
  assert.deepEqual(b.coverage, [{ assetRefs: ["sonar:test:app", "sonar:test:empty"], scope: "vuln" }]);
  assert.ok(b.warnings.some((w) => /1 issue\(s\) without a key/.test(w)) && b.warnings.some((w) => /1 issue\(s\) marked false positive, accepted or deferred/.test(w)));
  assert.deepEqual(fromSonarIssues(p.issues, p.components, "x").coverage, [], "a saved file re-checks nothing");
  assert.deepEqual(sonarProjectKeys({ paging: { total: 2 }, components: [{ key: "a" }, { key: "b" }] }), { keys: ["a", "b"], total: 2 });
  assert.throws(() => sonarIssuesPage({ value: [] }), /Expecting a SonarQube api\/issues\/search response/);
});
