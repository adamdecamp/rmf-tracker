// Mimecast Email Security Cloud Gateway threat events, from the API 2.0 SIEM stream (GET /siem/v1/events/cg). Pure.
// Built from Mimecast's developer portal (developer.services.mimecast.com): the OpenAPI specification for "Threats,
// Security Events, and Data" (types, a single event type; dateRangeStartsAt; pageSize up to 100; nextPage; response
// value, @nextPage, isCaughtUp; logs kept 24 hours; 300 calls an hour), the API overview (POST /oauth/token with the
// client credentials grant, tokens valid 30 minutes; global, US, UK and DE gateways), and the SIEM tutorial's field
// tables and sample lines for the URL Protect (blocked clicks), Attachment Protect (malicious files) and
// Impersonation Protect event types. Not run against a live account.

import { isOneOf } from "./guards-core.ts";
import { emptyObs, type Batch, type Obs, type IdentityObs, type Severity } from "./integ-core.ts";
import { isObjectLike, isRecord } from "./guards-core.ts";

export const MIMECAST_TYPES = ["url protect", "attachment protect", "impersonation protect"] as const;
export const MIMECAST_GATEWAYS: Record<string, string> = { global: "https://api.services.mimecast.com", us: "https://us-api.services.mimecast.com", uk: "https://uk-api.services.mimecast.com", de: "https://de-api.services.mimecast.com" };

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const when = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN; if (Number.isFinite(n) && n > 0) return new Date(n).toISOString(); if (typeof v === "string") { const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); } return null; };

export function mimecastPage(d: unknown): { value: Record<string, unknown>[]; nextPage: string | null; caughtUp: boolean } {
  const o = isRecord(d) ? d : null;
  if (!o || typeof o !== "object" || !Array.isArray(o.value)) throw new Error("Expecting a Mimecast SIEM events response ({ \"value\": [...], \"@nextPage\": ... }).");
  return { value: o.value.filter(isObjectLike), nextPage: s(o["@nextPage"]), caughtUp: o.isCaughtUp === true };
}

/**
 * Each event is an alert on its recipient. Mimecast gives no severity, so RAMP reads it from the action: a blocked click
 * or a malicious attachment caught is informational and closed (nothing reached the user); an impersonation detection
 * whose action was None (the message went on, possibly tagged) is medium and open; a held one informational and closed.
 */
export function fromMimecastEvents(list: Record<string, unknown>[], label: string): Batch {
  const ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, other = 0;
  for (const e of list) {
    const type = (s(e.eventType) ?? "").toLowerCase();
    if (!isOneOf(MIMECAST_TYPES, type)) { other++; continue; }
    const agg = s(e.aggregateId) ?? s(e.processingId) ?? s(e.messageId), ts = when(e.timestamp);
    if (!agg || !ts) { skipped++; continue; }
    const rcpt = (s(e.recipients) ?? "").split(/[;,]/)[0]?.trim().toLowerCase() || null;
    if (rcpt && !ids.has(rcpt)) { const at = rcpt.indexOf("@"); ids.set(rcpt, { ref: rcpt, account: at > 0 ? rcpt.slice(0, at) : rcpt, domain: at > 0 ? rcpt.slice(at + 1) : null, upn: null }); }
    const action = s(e.action) ?? s(e.subType);
    let sev: Severity = "info", open = false, title: string;
    if (type === "url protect") title = `Blocked click to ${s(e.urlCategory) ?? "a malicious"} URL${s(e.subject) ? `: ${e.subject}` : ""}`;
    else if (type === "attachment protect") title = `Malicious attachment caught: ${s(e.fileName) ?? "file"}${s(e.subject) ? ` (${e.subject})` : ""}`;
    else { const passed = /^none$/i.test(action ?? ""); sev = passed ? "medium" : "info"; open = passed; title = `Impersonation detected${passed ? " (message not held)" : " and held"}${s(e.subject) ? `: ${e.subject}` : ""}`; }
    const detail = type === "url protect" ? `URL ${s(e.url) ?? "?"}${s(e.blockReason) ? `; block reason ${e.blockReason}` : ""}.`
      : type === "attachment protect" ? `File ${s(e.fileName) ?? "?"} (${s(e.fileMime) ?? "?"}), SHA-256 ${s(e.sha256) ?? "?"}.`
      : `Policy ${s(e.policyDefinition) ?? "?"}; ${s(e.itemsDetected) ?? "?"} item(s) detected${/^true$/i.test(String(e.taggedMalicious)) ? "; tagged malicious" : ""}.`;
    obs.push(emptyObs({
      type: "alert", identityRef: rcpt, sourceId: `${type}|${agg}|${rcpt ?? ""}|${s(e.url) ?? s(e.sha256) ?? ""}`, title: title.slice(0, 300),
      description: [detail, `Sender ${s(e.senderEnvelope) ?? s(e.senderDomain) ?? "?"}${s(e.senderIp) ?? s(e.sourceIp) ? ` (${s(e.senderIp) ?? s(e.sourceIp)})` : ""}, route ${s(e.route) ?? s(e.direction) ?? "?"}.`, open ? "" : "Stopped by Mimecast: nothing reached the user."].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: action ? `action ${action}` : null, severity: sev, statusOrig: [type, action].filter(Boolean).join(", "), open,
      detectedAt: ts, firstSeen: ts, lastSeen: ts, observedAt: ts, confidence: rcpt ? "high" : "medium", reviewNeeded: !rcpt,
      raw: { event_type: type, aggregate_id: s(e.aggregateId), processing_id: s(e.processingId), message_id: s(e.messageId), action, sender: s(e.senderEnvelope), url: s(e.url), url_category: s(e.urlCategory), file: s(e.fileName), sha256: s(e.sha256), policy: s(e.policyDefinition) },
    }));
  }
  if (skipped) warn.push(`${skipped} event(s) without an identifier or time were skipped.`);
  if (other) warn.push(`${other} event(s) of other types (receipt, process, delivery and so on) were left out.`);
  if (obs.length) warn.push("Mimecast gives no severity: blocked clicks, caught attachments and held impersonations read as informational and closed, impersonations not held as medium and open (RAMP's reading).");
  return { assets: [], identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}
