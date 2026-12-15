// Tenable OT Security (OT Exposure) assets and their vulnerability plugins, from the GraphQL API. Pure. Built from the
// Tenable Developer Portal (POST https://<host>/graphql with X-APIKeys: key=<key>; assets(filter, sort, first, after)
// with pageInfo and totalCount; the hidden filter and risk / id sort it shows) and the queries and recorded responses
// in Tenable's own pyTenable library (tenable/ot): asset fields (id, name, type, category, criticality, vendor, model,
// firmwareVersion, os, purdueLevel, firstSeen, lastSeen, ips { nodes }, macs { nodes }, plugins { nodes { id, name,
// source, family, severity } }), plugin severities Info / Low / Medium / High / Critical, and plugin details
// (description, solution, cvssBaseScore, cvssV3BaseScore as strings, refs { name value } with CVE entries). Not run
// against a live appliance.

import { isObjectLike, asRecord, dig, asArray } from "./guards-core.ts";
import { emptyObs, emptyAsset, isIp, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

export const TOT_ASSETS = `query assets($filter: AssetExpressionsParams, $sort: [AssetSortParams!]!, $limit: Int, $startAt: String) {
  assets(filter: $filter, sort: $sort, first: $limit, after: $startAt) {
    pageInfo { endCursor }
    count: totalCount
    nodes { id name type category criticality vendor model firmwareVersion os purdueLevel firstSeen lastSeen ips { nodes } macs { nodes } plugins { nodes { id name source family severity } } }
  }
}`;
export const TOT_PLUGINS = `query plugins($sort: [PluginSortParams!]!, $limit: Int, $startAt: String) {
  plugins(sort: $sort, first: $limit, after: $startAt) {
    pageInfo { endCursor }
    nodes { id name severity details { description solution cvssBaseScore cvssV3BaseScore refs { name value } } }
  }
}`;
/** pyTenable's default asset export: hidden assets left out, sorted by risk then id. */
export const TOT_ASSET_VARS = { filter: { op: "Equal", field: "hidden", values: "false" }, sort: [{ field: "risk", direction: "DescNullLast" }, { field: "id", direction: "AscNullLast" }] };

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const num = (v: unknown) => { const n = Number(v); return v == null || v === "" || !Number.isFinite(n) ? null : n; };

/** One page of a GraphQL connection (assets or plugins); GraphQL errors are raised. */
export function totPage(d: unknown, model: "assets" | "plugins"): { nodes: Record<string, unknown>[]; endCursor: string | null; count: number | null } {
  const o: unknown = d;
  if (Array.isArray(dig(o, "errors")) && dig(o, "errors", "length")) throw new Error(`Tenable OT: ${String(dig(o, "errors", 0, "message") ?? "GraphQL error").slice(0, 300)}`);
  const c = dig(o, "data", model);
  if (!c || !Array.isArray(dig(c, "nodes"))) throw new Error(`Expecting a Tenable OT GraphQL ${model} response (data.${model}.nodes).`);
  return { nodes: asArray(dig(c, "nodes")).filter(isObjectLike), endCursor: s(dig(c, "pageInfo", "endCursor")), count: num(dig(c, "count") ?? dig(c, "totalCount")) };
}

const SEV: Record<string, Severity> = { Critical: "critical", High: "high", Medium: "medium", Low: "low", Info: "info" };

/**
 * Assets (UUID, IPs, MACs, OS, with vendor, model, firmware and Purdue level kept) and, for each, the plugins Tenable OT
 * reports on it as vulnerabilities, with CVEs, CVSS and solution from the plugin details when read. Info plugins are
 * facts about the asset and are left out. When the asset list was read in full, those assets are re-checked.
 */
export function fromTenableOt(assets: Record<string, unknown>[], plugins: Record<string, unknown>[], label: string, opts: { complete: boolean }): Batch {
  const out: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  const det = new Map(plugins.map((p) => [String(p.id), p]));
  let skipped = 0, info = 0;
  for (const a of assets) {
    const id = s(a.id); if (!id) { skipped++; continue; }
    const ref = `tot:${id}`, ips = (asArray(dig(a.ips, "nodes"))).map(String).filter(isIp), macs = (asArray(dig(a.macs, "nodes"))).map(String);
    out.push(emptyAsset({ ref, ip: ips[0] ?? null, mac: macs[0]?.toLowerCase() ?? null, agentId: id, os: s(a.os) }));
    const where = [s(a.name), [s(a.vendor), s(a.model)].filter(Boolean).join(" "), s(a.firmwareVersion) ? `firmware ${a.firmwareVersion}` : "", s(a.purdueLevel) ? `Purdue ${a.purdueLevel}` : ""].filter(Boolean).join(", ");
    for (const pRaw of asArray(dig(a.plugins, "nodes"))) {
      const p = asRecord(pRaw);
      const pid = s(dig(p, "id")), sev = s(dig(p, "severity"));
      if (!pid) continue;
      if (sev === "Info") { info++; continue; }
      const d = asRecord(det.get(pid)?.details);
      const cves = [...new Set((Array.isArray(d.refs) ? d.refs : []).filter((r: unknown) => /^cve$/i.test(String(dig(r, "name")))).map((r: unknown) => String(dig(r, "value")).toUpperCase()).filter((c: string) => /^CVE-\d{4}-\d{4,}$/.test(c)))] as string[];
      const v3 = num(d.cvssV3BaseScore), v2 = num(d.cvssBaseScore);
      obs.push(emptyObs({
        type: "vulnerability", assetRef: ref, sourceId: `${id}|${pid}`, title: String(p.name ?? `Plugin ${pid}`).slice(0, 300),
        description: [where ? `Asset: ${where}.` : "", s(d.description) ?? "", s(p.source) ? `Source ${p.source}${s(p.family) ? `, family ${p.family}` : ""}.` : ""].filter(Boolean).join(" ").slice(0, 4000),
        severityOrig: sev, severity: SEV[String(sev)] ?? null, cvss: v3 ?? v2, cvssVersion: v3 != null ? "3" : v2 != null ? "2" : null, cves, pluginId: pid, remediation: s(d.solution),
        firstSeen: iso(a.firstSeen), lastSeen: iso(a.lastSeen), observedAt: iso(a.lastSeen), statusOrig: "reported", open: true,
        raw: { asset_id: id, asset_name: s(a.name), type: s(a.type), category: s(a.category), criticality: s(a.criticality), vendor: s(a.vendor), model: s(a.model), firmware: s(a.firmwareVersion), purdue_level: s(a.purdueLevel), plugin_source: s(p.source), plugin_family: s(p.family) },
      }));
    }
  }
  if (skipped) warn.push(`${skipped} asset(s) without an id were skipped.`);
  if (info) warn.push(`${info} informational plugin result(s) were left out (facts about the asset, not weaknesses).`);
  if (!opts.complete) warn.push("The asset list wasn't read in full, so assets aren't re-checked this time.");
  return { assets: out, identities: [], obs, coverage: opts.complete && out.length ? [{ assetRefs: out.map((a) => a.ref), scope: "vuln" }] : [], warnings: warn, sourceLabel: label };
}

/* ---------- events (policy hits) ---------- */
// From pyTenable's EVENTS_QUERY, EventSchema and recorded test response: events(filter, search, sort, first, after) with
// id, eventType { type group description category }, srcIP, dstIP, time, severity (e.g. "Medium"), category, resolved,
// resolvedTs, resolvedUser, comment, protocolNiceName, policy { id title level }, srcAssets / dstAssets { nodes { id name } },
// logId, type; pyTenable's default sort is { field: "eventId", direction: "DescNullLast" } (newest first). No server-side
// time filter for events is shown there, so RAMP reads newest first and stops at the last sync.

export const TOT_EVENTS = `query events($sort: [EventsSortParams!]!, $limit: Int, $startAt: String) {
  events(sort: $sort, first: $limit, after: $startAt) {
    pageInfo { endCursor }
    nodes { id eventType { type group description category } srcIP dstIP time severity category resolved resolvedTs resolvedUser comment protocolNiceName policy { id title level } srcAssets { nodes { id name } } dstAssets { nodes { id name } } logId type }
  }
}`;
export const TOT_EVENT_SORT = [{ field: "eventId", direction: "DescNullLast" }];

export function totEventsPage(d: unknown): { nodes: Record<string, unknown>[]; endCursor: string | null } {
  const o: unknown = d;
  if (Array.isArray(dig(o, "errors")) && dig(o, "errors", "length")) throw new Error(`Tenable OT: ${String(dig(o, "errors", 0, "message") ?? "GraphQL error").slice(0, 300)}`);
  const c = dig(o, "data", "events");
  if (!c || !Array.isArray(dig(c, "nodes"))) throw new Error("Expecting a Tenable OT GraphQL events response (data.events.nodes).");
  return { nodes: asArray(dig(c, "nodes")).filter(isObjectLike), endCursor: s(dig(c, "pageInfo", "endCursor")) };
}

/**
 * Each event (a policy hit) is an alert on its destination asset, or its source when there's no destination asset; the
 * asset refs match the assets this connector reads. Open until Tenable OT marks it resolved. Severity is Tenable OT's.
 */
export function fromTenableOtEvents(events: Record<string, unknown>[], label: string): Batch {
  const obs: Obs[] = [], warn: string[] = [], odd = new Set<string>();
  let resolved = 0;
  for (const e of events) {
    const id = s(e.id); if (!id) continue;
    const dst = Array.isArray(dig(e.dstAssets, "nodes")) ? dig(e.dstAssets, "nodes", 0) : null, src = Array.isArray(dig(e.srcAssets, "nodes")) ? dig(e.srcAssets, "nodes", 0) : null;
    const at = s(dig(dst, "id")) ?? s(dig(src, "id"));
    const sev = s(e.severity); if (sev && !SEV[sev] && sev !== "None") odd.add(sev);
    if (e.resolved === true) resolved++;
    const what = s(dig(e.policy, "title")) ?? s(dig(e.eventType, "description")) ?? s(e.type) ?? "Policy event";
    obs.push(emptyObs({
      type: "alert", assetRef: at ? `tot:${at}` : null, sourceId: `event:${id}`, sourceRef: s(e.logId),
      title: `Tenable OT event: ${what}`.slice(0, 300),
      description: [s(dig(e.eventType, "description")) && dig(e.eventType, "description") !== what ? `${dig(e.eventType, "description")}.` : "", `From ${s(dig(src, "name")) ?? s(e.srcIP) ?? "?"} to ${s(dig(dst, "name")) ?? s(e.dstIP) ?? "?"}${s(e.protocolNiceName) ? ` over ${e.protocolNiceName}` : ""}.`,
        s(e.category) ? `Category ${e.category}.` : "", e.resolved === true ? `Resolved${s(e.resolvedUser) ? ` by ${e.resolvedUser}` : ""}.` : "", s(e.comment) ? `Comment: ${e.comment}` : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: sev, severity: sev === "None" ? "info" : SEV[sev ?? ""] ?? null, statusOrig: e.resolved === true ? "resolved" : "unresolved", open: e.resolved !== true,
      detectedAt: iso(e.time), firstSeen: iso(e.time), observedAt: iso(e.resolvedTs) ?? iso(e.time), provenance: "api",
      raw: { event_id: id, log_id: e.logId ?? null, event_type: s(dig(e.eventType, "type")), group: s(dig(e.eventType, "group")), policy_id: s(dig(e.policy, "id")), policy_level: s(dig(e.policy, "level")), src_ip: s(e.srcIP), dst_ip: s(e.dstIP) },
    }));
  }
  if (resolved) warn.push(`${resolved} event(s) already resolved in Tenable OT.`);
  if (odd.size) warn.push(`Event severities not in Tenable OT's plugin scale, left without a severity: ${[...odd].join(", ")}.`);
  return { assets: [], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
