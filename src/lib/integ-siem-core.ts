// Elastic Security detection alerts and Microsoft Sentinel incidents, as alerts in the integration layer. Pure.
//
// Elastic: the Kibana "Find and/or aggregate detection alerts" API (POST /api/detection_engine/signals/search) returns
// an Elasticsearch search response; field names per Elastic's alert schema (kibana.alert.rule.name,
// kibana.alert.severity low|medium|high|critical, kibana.alert.risk_score, kibana.alert.workflow_status,
// kibana.alert.original_time, kibana.alert.reason, kibana.alert.rule.threat), with ECS host.* and user.* copied from the
// source event when present. Elastic recommends reading the `fields` option rather than `_source`, so both are read.
//
// Sentinel: the Azure Resource Manager "Incidents - List" operation (api-version 2025-09-01), whose properties are
// title, description, severity (High|Medium|Low|Informational), status (New|Active|Closed), classification,
// incidentNumber, incidentUrl, the created/modified/first/last activity times, owner, labels and additionalData
// (alertsCount, alertProductNames, tactics, providerIncidentUrl). A Sentinel incident is a case grouping alerts, not a
// confirmed incident, so it is recorded as an alert with its classification kept.

import { asRecord, dig, asArray, isObjectLike } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, isIp, type Batch, type Obs, type AssetObs, type IdentityObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string" && typeof v !== "number") return null; const t = Date.parse(String(v)); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/* ---------- Elastic Security ---------- */

/** A field from an alert hit: the `fields` option (arrays of values), dotted `_source` keys, or nested `_source` objects. */
export function elasticField(hit: Record<string, unknown>, name: string): unknown {
  const f = dig(hit.fields, name);
  if (f !== undefined) return Array.isArray(f) ? (f.length === 1 ? f[0] : f) : f;
  const src = asRecord(hit._source);
  if (name in src) return src[name];
  let cur: unknown = src;
  for (const part of name.split(".")) { if (!isObjectLike(cur)) return undefined; cur = cur[part]; }
  return cur;
}

const ELASTIC_SEV: Record<string, Severity> = { low: "low", medium: "medium", high: "high", critical: "critical" };

/** The alert hits from a search response, a saved response, or a plain list of hits. */
export function elasticHits(doc: unknown): Record<string, unknown>[] {
  if (Array.isArray(doc)) return doc;
  { const v = dig(doc, "hits", "hits"); if (Array.isArray(v)) return v; }
  throw new Error("No alert hits: expecting the detection alerts search response ({\"hits\": {\"hits\": [...]}}) or a list of hits.");
}

export function fromElasticAlerts(hits: Record<string, unknown>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  for (const h of hits) {
    const id = s(h._id) ?? s(elasticField(h, "kibana.alert.uuid"));
    const rule = s(elasticField(h, "kibana.alert.rule.name"));
    if (!id || !rule) { skipped++; continue; }
    const hostName = normHost(s(elasticField(h, "host.name"))), ipv = elasticField(h, "host.ip");
    // An IPv4 address when the host has one (link-local IPv6 addresses say little about which asset it is).
    const ips = (Array.isArray(ipv) ? ipv : [ipv]).map((x) => s(x)).filter((x): x is string => !!x && isIp(x));
    const ip = ips.find((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x)) ?? ips[0] ?? null;
    const ref = hostName ?? ip;
    if (ref && !assets.has(ref)) assets.set(ref, emptyAsset({ ref, hostname: hostName && !hostName.includes(".") ? hostName : hostName?.split(".")[0] ?? null, fqdn: hostName?.includes(".") ? hostName : null, ip: ip && isIp(ip) ? ip : null }));
    const userName = s(elasticField(h, "user.name")), userDomain = s(elasticField(h, "user.domain"));
    const idRef = userName ? `u:${(userDomain ? `${userDomain}\\${userName}` : userName).toLowerCase()}` : null;
    if (idRef && userName && !ids.has(idRef)) ids.set(idRef, { ref: idRef, account: userName, domain: userDomain, upn: null });
    const sev = s(elasticField(h, "kibana.alert.severity"))?.toLowerCase() ?? null, risk = Number(elasticField(h, "kibana.alert.risk_score"));
    const wf = s(elasticField(h, "kibana.alert.workflow_status"))?.toLowerCase() ?? null;
    const t = iso(elasticField(h, "kibana.alert.original_time")) ?? iso(elasticField(h, "@timestamp"));
    const threat = elasticField(h, "kibana.alert.rule.threat");
    const tactics = (Array.isArray(threat) ? threat : threat ? [threat] : []).map((x: unknown) => s(dig(x, "tactic", "name"))).filter(Boolean);
    obs.push(emptyObs({
      type: "alert", assetRef: ref, identityRef: idRef, sourceId: id, title: cap(rule, 300), description: cap(s(elasticField(h, "kibana.alert.reason")) ?? "", 4000),
      severityOrig: sev ? `Elastic ${sev}${Number.isFinite(risk) ? ` (risk ${risk})` : ""}` : null, severity: sev ? ELASTIC_SEV[sev] ?? null : null,
      detectedAt: t, firstSeen: t, lastSeen: iso(elasticField(h, "@timestamp")) ?? t, observedAt: iso(elasticField(h, "@timestamp")),
      // closed is reported as not open; open and acknowledged are still open. Unknown values stay unknown.
      statusOrig: wf, open: wf === "closed" ? false : wf === "open" || wf === "acknowledged" ? true : null,
      confidence: ref ? "high" : "low", reviewNeeded: !ref,
      raw: { index: s(h._index), rule_uuid: s(elasticField(h, "kibana.alert.rule.uuid")), risk_score: Number.isFinite(risk) ? risk : null, tactics, workflow_status: wf },
    }));
  }
  if (skipped) warn.push(`${skipped} hit(s) without an id or rule name were skipped.`);
  return { assets: [...assets.values()], identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/** The latest alert time in a page, for the next window (Elastic doesn't document a paging cursor for this API). */
export const latestElasticTime = (hits: Record<string, unknown>[]) => hits.map((h) => iso(elasticField(h, "@timestamp"))).filter((x): x is string => !!x).sort().pop() ?? null;

/** The search body for one window: alerts at or after `since`, oldest first. */
export function elasticQuery(since: string, size: number, includeClosed: boolean) {
  const filter: unknown[] = [{ range: { "@timestamp": { gte: since } } }];
  if (!includeClosed) filter.push({ bool: { must_not: { match_phrase: { "kibana.alert.workflow_status": "closed" } } } });
  return { query: { bool: { filter } }, size, sort: [{ "@timestamp": { order: "asc" } }],
    fields: ["@timestamp", "kibana.alert.*", "host.name", "host.ip", "user.name", "user.domain"], _source: false };
}

/* ---------- Microsoft Sentinel ---------- */

const SENTINEL_SEV: Record<string, Severity> = { high: "high", medium: "medium", low: "low", informational: "info" };

export function sentinelIncidents(doc: unknown): Record<string, unknown>[] {
  if (Array.isArray(doc)) return doc;
  { const v = dig(doc, "value"); if (Array.isArray(v)) return v; }
  throw new Error("No incidents: expecting the Incidents - List response ({\"value\": [...]}) or a list of incidents.");
}

export function fromSentinelIncidents(list: Record<string, unknown>[], label: string): Batch {
  const obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  for (const i of list) {
    const p = asRecord(i?.properties);
    const id = s(i?.name) ?? s(i?.id);
    if (!id || !p.title) { skipped++; continue; }
    const sev = s(p.severity)?.toLowerCase() ?? null, status = s(p.status);
    const add = asRecord(p.additionalData);
    obs.push(emptyObs({
      type: "alert", sourceId: id, sourceRef: s(p.incidentUrl), title: cap(`#${p.incidentNumber ?? "?"} ${p.title}`, 300), description: cap(s(p.description) ?? "", 4000),
      severityOrig: sev ? `Sentinel ${p.severity}` : null, severity: sev ? SENTINEL_SEV[sev] ?? null : null,
      detectedAt: iso(p.createdTimeUtc), firstSeen: iso(p.firstActivityTimeUtc) ?? iso(p.createdTimeUtc), lastSeen: iso(p.lastActivityTimeUtc) ?? iso(p.lastModifiedTimeUtc), observedAt: iso(p.lastModifiedTimeUtc),
      statusOrig: [status, p.classification && `classified ${p.classification}${p.classificationReason ? ` (${p.classificationReason})` : ""}`].filter(Boolean).join(", ") || null,
      open: status === "Closed" ? false : status === "New" || status === "Active" ? true : null,
      confidence: "medium",
      raw: { incident_number: p.incidentNumber ?? null, classification: s(p.classification), owner: s(dig(p.owner, "assignedTo")) ?? s(dig(p.owner, "userPrincipalName")), alerts: add.alertsCount ?? null,
        products: add.alertProductNames ?? [], tactics: add.tactics ?? [], labels: asArray(p.labels).map((l) => s(dig(l, "labelName"))).filter(Boolean), provider: s(p.providerName), provider_incident_url: s(add.providerIncidentUrl) },
    }));
  }
  if (skipped) warn.push(`${skipped} incident(s) without an id or title were skipped.`);
  if (obs.length) warn.push("The incident list names no hosts, so these alerts are not tied to an asset; each links back to the incident in Sentinel.");
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/** A nextLink is followed only on the same host as the first request, so a response can't redirect the connector elsewhere. */
export function sameHostLink(next: unknown, base: string): string | null {
  if (typeof next !== "string") return null;
  try { return new URL(next).host === new URL(base).host && new URL(next).protocol === "https:" ? next : null; } catch { return null; }
}
