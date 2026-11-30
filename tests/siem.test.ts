import { test } from "node:test";
import assert from "node:assert/strict";
import { fromElasticAlerts, elasticHits, elasticField, elasticQuery, latestElasticTime, fromSentinelIncidents, sentinelIncidents, sameHostLink } from "../src/lib/integ-siem-core.ts";

// Sanitized, hand-written samples shaped per Elastic's alert schema and Microsoft's Incidents - List schema.
const BS = String.fromCharCode(92);
const elasticResp = { took: 3, timed_out: false, hits: { total: { value: 3 }, hits: [
  { _index: ".internal.alerts-security.alerts-default-000001", _id: "a1", fields: { "@timestamp": ["2026-11-30T10:00:00.000Z"], "kibana.alert.rule.name": ["TEST Suspicious PowerShell"], "kibana.alert.severity": ["high"], "kibana.alert.risk_score": [73],
    "kibana.alert.workflow_status": ["open"], "kibana.alert.original_time": ["2026-11-30T09:59:58.000Z"], "kibana.alert.reason": ["TEST process event on web01"], "host.name": ["web01.example.test"], "host.ip": ["fe80::1", "10.50.0.1"], "user.name": ["pat"], "user.domain": ["CORP"] } },
  { _id: "a2", _source: { "@timestamp": "2026-11-30T11:00:00.000Z", kibana: { alert: { rule: { name: "TEST Closed one", threat: [{ tactic: { name: "Execution" } }] }, severity: "low", workflow_status: "closed" } } } },
  { _id: "a3", fields: { "@timestamp": ["2026-11-30T12:00:00.000Z"] } },
] } };

test("Elastic alerts: fields and _source read alike; severity, status, host, account and tactics; incomplete hits counted", () => {
  const hits = elasticHits(elasticResp);
  assert.equal(elasticField(hits[1], "kibana.alert.rule.name"), "TEST Closed one", "nested _source");
  const b = fromElasticAlerts(hits, "elastic");
  assert.equal(b.obs.length, 2);
  const [a, c] = b.obs;
  assert.equal(a.sourceId, "a1"); assert.equal(a.severity, "high"); assert.equal(a.severityOrig, "Elastic high (risk 73)"); assert.equal(a.open, true);
  assert.equal(a.firstSeen, "2026-11-30T09:59:58.000Z"); assert.equal(a.assetRef, "web01.example.test"); assert.equal(a.identityRef, `u:corp${BS}pat`);
  assert.equal(b.assets[0].ip, "10.50.0.1", "the IPv4 address is kept"); assert.equal(b.assets[0].fqdn, "web01.example.test");
  assert.equal(c.open, false, "closed is reported as not open"); assert.equal(c.severity, "low"); assert.deepEqual(c.raw.tactics, ["Execution"]); assert.equal(c.reviewNeeded, true, "no host named");
  assert.ok(b.warnings.some((w) => /1 hit\(s\) without an id or rule name/.test(w)));
  assert.equal(latestElasticTime(hits), "2026-11-30T12:00:00.000Z");
  assert.throws(() => elasticHits({ took: 1 }), /No alert hits/);
});

test("Elastic query: a time window, oldest first, closed alerts left out unless asked", () => {
  const q = elasticQuery("2026-11-30T00:00:00Z", 500, false) as any;
  assert.deepEqual(q.query.bool.filter[0], { range: { "@timestamp": { gte: "2026-11-30T00:00:00Z" } } });
  assert.equal(q.query.bool.filter.length, 2); assert.equal(q.size, 500); assert.deepEqual(q.sort, [{ "@timestamp": { order: "asc" } }]);
  assert.equal((elasticQuery("x", 10, true) as any).query.bool.filter.length, 1);
});

const sentinel = { value: [
  { id: "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.OperationalInsights/workspaces/ws/providers/Microsoft.SecurityInsights/incidents/73e01a99-5cd7-4139-a149-9f2736ff2ab5",
    name: "73e01a99-5cd7-4139-a149-9f2736ff2ab5", type: "Microsoft.SecurityInsights/incidents",
    properties: { title: "TEST Multiple failed sign-ins", description: "TEST", severity: "Medium", status: "Active", classification: null, incidentNumber: 3177, incidentUrl: "https://portal.azure.com/#asset/Microsoft_Azure_Security_Insights/Incident/x",
      createdTimeUtc: "2026-11-29T08:00:00Z", lastModifiedTimeUtc: "2026-11-30T08:00:00Z", firstActivityTimeUtc: "2026-11-29T07:50:00Z", lastActivityTimeUtc: "2026-11-29T07:59:00Z",
      owner: { assignedTo: "TEST Analyst" }, labels: [{ labelName: "TEST", labelType: "User" }], additionalData: { alertsCount: 4, alertProductNames: ["Azure Sentinel"], tactics: ["CredentialAccess"] }, providerName: "Azure Sentinel" } },
  { name: "closed-1", properties: { title: "TEST Closed", severity: "Informational", status: "Closed", classification: "FalsePositive", classificationReason: "IncorrectAlertLogic", incidentNumber: 1, createdTimeUtc: "2026-11-01T00:00:00Z", lastModifiedTimeUtc: "2026-11-02T00:00:00Z" } },
  { name: "no-title", properties: {} },
] };

test("Sentinel incidents: recorded as alerts with classification kept, severity and status mapped, link back to Sentinel", () => {
  const b = fromSentinelIncidents(sentinelIncidents(sentinel), "sentinel");
  assert.equal(b.obs.length, 2);
  const [a, c] = b.obs;
  assert.equal(a.type, "alert"); assert.equal(a.title, "#3177 TEST Multiple failed sign-ins"); assert.equal(a.severity, "medium"); assert.equal(a.open, true);
  assert.equal(a.sourceRef, "https://portal.azure.com/#asset/Microsoft_Azure_Security_Insights/Incident/x"); assert.deepEqual(a.raw.tactics, ["CredentialAccess"]); assert.equal(a.raw.alerts, 4);
  assert.equal(c.severity, "info"); assert.equal(c.open, false); assert.equal(c.statusOrig, "Closed, classified FalsePositive (IncorrectAlertLogic)");
  assert.ok(b.warnings.some((w) => /1 incident\(s\) without an id or title/.test(w)));
  assert.throws(() => sentinelIncidents({}), /No incidents/);
});

test("a nextLink is followed only on the same https host", () => {
  const base = "https://management.azure.com/subscriptions/x/incidents?api-version=2025-09-01";
  assert.equal(sameHostLink("https://management.azure.com/next?$skipToken=a", base), "https://management.azure.com/next?$skipToken=a");
  assert.equal(sameHostLink("https://evil.example/next", base), null);
  assert.equal(sameHostLink("http://management.azure.com/next", base), null);
  assert.equal(sameHostLink(undefined, base), null);
});
