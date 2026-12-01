// Okta System Log security events. Pure. Built from Okta's developer documentation: "List all System Log events"
// (GET /api/v1/logs: since, until, after, filter (SCIM: eq, ne, sw, co, ew), q, limit up to 1,000, sortOrder), the System
// Log query guide (polling requests, without until and in ascending order, always return a next link, even with no new
// events; follow next links rather than paging by since and until; 90 days are kept), the Event Types catalog, and Okta's
// published management OpenAPI (LogEvent: uuid, published, eventType, severity DEBUG / INFO / WARN / ERROR,
// displayMessage, outcome { result: SUCCESS, FAILURE, SKIPPED, ALLOW, DENY, CHALLENGE, UNKNOWN, RATE_LIMIT, ...; reason },
// actor { id, type, alternateId, displayName }, client { ipAddress, zone, geographicalContext { city, state, country } },
// target [{ id, type, alternateId, displayName }]). Which event types matter, and their severity, is RAMP's reading.

import { emptyObs, type Batch, type Obs, type IdentityObs, type Severity } from "./integ-core.ts";

/** Event types from Okta's catalog that RAMP reads by default, with RAMP's severity for each. */
export const OKTA_LOG_EVENTS: Record<string, Severity> = {
  "security.threat.detected": "high", "security.attack.start": "high", "security.breached_credential.detected": "high", "security.threat.ioc.detect": "high",
  "user.mfa.attempt_bypass": "high", "user.risk.detect": "medium", "user.mfa.factor.suspend": "medium", "user.mfa.factor.deactivate": "medium",
  "user.account.privilege.grant": "medium", "group.privilege.grant": "medium", "app.oauth2.client.privilege.grant": "medium", "iam.resourceset.bindings.add": "medium",
  "system.api_token.create": "medium", "system.api_token.request_outside_allowed_range": "medium", "user.account.lock.limit": "medium",
  "user.account.lock": "low", "security.request.blocked": "low", "application.policy.sign_on.deny_access": "low",
};

/** A SCIM filter for the chosen event types ("eventType eq ... or ..."). */
export function oktaLogFilter(types: string[]): string {
  const ok = types.filter((t) => /^[a-z0-9_.]+$/i.test(t));
  if (!ok.length) throw new Error("Choose at least one Okta event type (letters, digits, dots and underscores).");
  return ok.map((t) => `eventType eq "${t}"`).join(" or ");
}

export function oktaLogEvents(d: unknown): Record<string, any>[] {
  if (!Array.isArray(d)) throw new Error("Expecting an Okta System Log response (a JSON array of LogEvent objects).");
  return d.filter((x) => !!x && typeof x === "object");
}

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

/**
 * Each event is an alert for review, on the user it concerns: the target user for privilege and lockout events where
 * one is named, otherwise the actor when it is a user. Severity comes from RAMP's table, or Okta's own WARN / ERROR as
 * medium for event types outside it.
 */
export function fromOktaLog(events: Record<string, any>[], label: string): Batch {
  const ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [], counts = new Map<string, number>();
  const ident = (login: string | null) => {
    if (!login) return null;
    const ref = login.toLowerCase(), [acct, dom] = ref.includes("@") ? [ref.split("@")[0], ref.split("@")[1]] : [ref, null];
    if (!ids.has(ref)) ids.set(ref, { ref, account: acct, domain: dom, upn: login.includes("@") ? login : null });
    return ref;
  };
  for (const e of events) {
    const id = s(e.uuid), type = s(e.eventType); if (!id || !type) continue;
    counts.set(type, (counts.get(type) ?? 0) + 1);
    const targets = Array.isArray(e.target) ? e.target : [];
    const tUser = targets.find((t: any) => s(t?.type) === "User");
    const user = s(tUser?.alternateId) ?? (s(e.actor?.type) === "User" ? s(e.actor?.alternateId) : null);
    const okSev = s(e.severity), result = s(e.outcome?.result);
    const sev = OKTA_LOG_EVENTS[type] ?? (okSev === "ERROR" || okSev === "WARN" ? "medium" : okSev === "INFO" ? "low" : null);
    const geo = e.client?.geographicalContext;
    const where = [s(e.client?.ipAddress), [s(geo?.city), s(geo?.state), s(geo?.country)].filter(Boolean).join(", "), s(e.client?.zone) && e.client.zone !== "null" ? `zone ${e.client.zone}` : ""].filter(Boolean).join(" ");
    obs.push(emptyObs({
      type: "alert", identityRef: ident(user), sourceId: `okta:${id}`, sourceRef: type,
      title: `Okta: ${s(e.displayMessage) ?? type}${user ? ` (${user})` : ""}`.slice(0, 300),
      description: [`Event ${type}${result ? `, outcome ${result}${s(e.outcome?.reason) ? ` (${e.outcome.reason})` : ""}` : ""}.`, s(e.actor?.alternateId) ? `Actor ${e.actor.alternateId}${s(e.actor?.type) ? ` (${e.actor.type})` : ""}.` : "",
        targets.length ? `Target ${targets.map((t: any) => s(t?.alternateId) ?? s(t?.displayName) ?? s(t?.id)).filter(Boolean).slice(0, 3).join(", ")}.` : "", where ? `From ${where}.` : ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: okSev, severity: sev, statusOrig: result, open: true, detectedAt: iso(e.published), firstSeen: iso(e.published), observedAt: iso(e.published), provenance: "api",
      raw: { uuid: id, event_type: type, outcome: result, reason: s(e.outcome?.reason), actor: s(e.actor?.alternateId), actor_type: s(e.actor?.type), ip: s(e.client?.ipAddress), transaction: s(e.transaction?.id) },
    }));
  }
  if (counts.size) warn.push(`Events by type: ${[...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t, n]) => `${t} ${n}`).join(", ")}.`);
  if (obs.length) warn.push("Which Okta event types are read, and their severity, is RAMP's reading; each event is an alert for review.");
  return { assets: [], identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}
