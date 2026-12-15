// PingOne audit activities. Pure. Built from Ping Identity's PingOne Platform API documentation
// (developer.pingidentity.com/pingone-api): "Audit Activities" (GET /v1/environments/{envID}/activities with a SCIM-like
// filter that must include a recordedAt range, e.g. recordedAt gt "..." AND recordedAt lt "..." AND action.type eq "...";
// the audit_reporting:read:activity permission; a lower rate limit than other endpoints; { _embedded: { activities } }),
// "Paging and ordering collections" (limit, and a _links.next link when more pages exist), and "Audit reporting events"
// for the action types. Activity fields: id, recordedAt, createdAt, correlationId, actors { user { id name }, client { id
// name } }, action { type description }, resources [{ type id name }], result { status description reason }, source
// { ipAddress userAgent }. Which action types matter, and their severity, is RAMP's reading.

import { isObjectLike, dig } from "./guards-core.ts";
import { emptyObs, type Batch, type Obs, type IdentityObs, type Severity } from "./integ-core.ts";

/** Action types from Ping's "Audit reporting events" reference that RAMP reads by default, with RAMP's severity. */
export const PING_LOG_EVENTS: Record<string, Severity> = {
  "DEVICE.FRAUD_REPORTED": "high", "DEVICE.PAIRING_FAILED_COMPROMISED": "high",
  "USER.LOCKED": "medium", "PASSWORD.LOCKED": "medium", "ROLE_ASSIGNMENT.CREATED": "medium", "SECRET.READ": "medium", "MFA_SETTINGS.UPDATED": "medium",
  "USER.ACCESS_DENIED": "low", "DEVICE.BLOCKED": "low",
};

/** The documented filter: a recordedAt range and one action type (Ping allows OR only within one attribute). */
export function pingLogFilter(since: string, until: string, type: string): string {
  if (!/^[A-Z][A-Z_]*\.[A-Z][A-Z_]*$/.test(type)) throw new Error(`"${type}" isn't a PingOne action type (RESOURCE.ACTION in capitals).`);
  return `recordedAt gt "${since}" AND recordedAt lt "${until}" AND action.type eq "${type}"`;
}

export function pingActivities(d: unknown): { activities: Record<string, unknown>[]; next: string | null } {
  const o: unknown = d;
  const a = dig(o, "_embedded", "activities");
  if (!Array.isArray(a)) throw new Error("Expecting a PingOne audit activities response ({ \"_embedded\": { \"activities\": [...] } }).");
  const next = dig(o, "_links", "next", "href");
  return { activities: a.filter(isObjectLike), next: typeof next === "string" ? next : null };
}

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

/** Each activity is an alert for review, on the user resource it concerns, otherwise the acting user. */
export function fromPingActivities(activities: Record<string, unknown>[], label: string): Batch {
  const ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [], counts = new Map<string, number>(), seen = new Set<string>();
  const ident = (login: string | null) => {
    if (!login) return null;
    const ref = login.toLowerCase(), at = ref.indexOf("@");
    if (!ids.has(ref)) ids.set(ref, { ref, account: at > 0 ? ref.slice(0, at) : ref, domain: at > 0 ? ref.slice(at + 1) : null, upn: at > 0 ? login : null });
    return ref;
  };
  for (const a of activities) {
    const id = s(a.id), type = s(dig(a.action, "type")); if (!id || !type || seen.has(id)) continue;
    seen.add(id); counts.set(type, (counts.get(type) ?? 0) + 1);
    const res = Array.isArray(a.resources) ? a.resources : [];
    const userRes = res.find((r: unknown) => s(dig(r, "type")) === "USER");
    const user = s(userRes?.name) ?? s(dig(a.actors, "user", "name"));
    const status = s(dig(a.result, "status"));
    obs.push(emptyObs({
      type: "alert", identityRef: ident(user), sourceId: `ping:${id}`, sourceRef: type,
      title: `PingOne: ${s(dig(a.action, "description")) ?? type}${user ? ` (${user})` : ""}`.slice(0, 300),
      description: [`Action ${type}${status ? `, result ${status}` : ""}${s(dig(a.result, "description")) ? `: ${dig(a.result, "description")}` : ""}.`, s(dig(a.actors, "user", "name")) ? `By ${dig(a.actors, "user", "name")}.` : s(dig(a.actors, "client", "name")) ? `By client ${dig(a.actors, "client", "name")}.` : "",
        res.length ? `Resources: ${res.map((r: unknown) => `${s(dig(r, "type")) ?? "?"} ${s(dig(r, "name")) ?? s(dig(r, "id")) ?? ""}`.trim()).slice(0, 3).join(", ")}.` : "", s(dig(a.source, "ipAddress")) ? `From ${dig(a.source, "ipAddress")}.` : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: null, severity: PING_LOG_EVENTS[type] ?? null, statusOrig: status, open: true,
      detectedAt: iso(a.recordedAt), firstSeen: iso(a.recordedAt), observedAt: iso(a.recordedAt), provenance: "api",
      raw: { activity_id: id, action_type: type, result: status, reason: s(dig(a.result, "reason")), correlation_id: s(a.correlationId), actor_user: s(dig(a.actors, "user", "name")), actor_client: s(dig(a.actors, "client", "name")), ip: s(dig(a.source, "ipAddress")) },
    }));
  }
  if (counts.size) warn.push(`Activities by type: ${[...counts].sort((x, y) => y[1] - x[1]).map(([t, n]) => `${t} ${n}`).join(", ")}.`);
  if (obs.length) warn.push("Which PingOne action types are read, and their severity, is RAMP's reading; each activity is an alert for review.");
  return { assets: [], identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}
