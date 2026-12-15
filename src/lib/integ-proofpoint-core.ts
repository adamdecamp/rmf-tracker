// Proofpoint Targeted Attack Protection (TAP) SIEM API events. Pure. Built from Proofpoint's SIEM API documentation
// (help.proofpoint.com, Threat Insight Dashboard > API Documentation > SIEM API): JSON responses with queryEndTime,
// messagesDelivered, messagesBlocked, clicksPermitted and clicksBlocked; message events (GUID, messageID, messageTime,
// subject, sender, recipient, toAddresses, senderIP, threatsInfoMap: threatID / threatId, threat, threatType,
// classification, threatStatus, threatTime, threatUrl, campaignId; spam / phish / impostor / malware scores,
// quarantineFolder and quarantineRule on blocked messages); click events (id, GUID, clickTime, url, clickIP, userAgent,
// recipient, sender, senderIP, threatID, threatTime, threatURL, threatStatus, classification, campaignId). Threat
// statuses active, cleared and falsePositive. Not run against a live account.

import { isObjectLike } from "./guards-core.ts";
import { emptyObs, type Batch, type Obs, type IdentityObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const num = (v: unknown) => { const n = Number(v); return v == null || v === "" || !Number.isFinite(n) ? null : n; };

export type TapResponse = { queryEndTime: string | null; messagesDelivered: Record<string, unknown>[]; messagesBlocked: Record<string, unknown>[]; clicksPermitted: Record<string, unknown>[]; clicksBlocked: Record<string, unknown>[] };
const KEYS = ["messagesDelivered", "messagesBlocked", "clicksPermitted", "clicksBlocked"] as const;

export function tapResponse(d: unknown): TapResponse {
  const o: unknown = d;
  if (!isObjectLike(o) || Array.isArray(o) || !KEYS.some((k) => Array.isArray(o[k]))) throw new Error("Expecting a Proofpoint TAP SIEM API JSON response (messagesDelivered, messagesBlocked, clicksPermitted, clicksBlocked).");
  const list = (k: string) => (Array.isArray(o[k]) ? o[k].filter(isObjectLike) : []);
  return { queryEndTime: iso(o.queryEndTime), messagesDelivered: list("messagesDelivered"), messagesBlocked: list("messagesBlocked"), clicksPermitted: list("clicksPermitted"), clicksBlocked: list("clicksBlocked") };
}

/** Classifications RAMP reads as high when the message reached the user or the click went through; spam reads as low. */
const HIGH = new Set(["malware", "phish", "impostor", "toad"]);
const firstAddr = (v: unknown): string | null => { const a = Array.isArray(v) ? v.map(String).find((x) => x.includes("@")) : s(v); return a ? a.trim().toLowerCase() : null; };

/**
 * One alert per threat on each event. Proofpoint gives no severity, so RAMP reads it from what happened: a delivered
 * message or permitted click with a malware, phish, impostor or TOAD threat is high, spam low; blocked ones are
 * informational and closed (nothing reached the user). Threats Proofpoint marks falsePositive are closed; cleared ones
 * are kept for review (the documentation doesn't define cleared). The recipient is the identity.
 */
export function fromTap(r: TapResponse, label: string): Batch {
  const ids = new Map<string, IdentityObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  const who = (addr: string | null) => {
    if (!addr) return null;
    const at = addr.indexOf("@");
    if (!ids.has(addr)) ids.set(addr, { ref: addr, account: at > 0 ? addr.slice(0, at) : addr, domain: at > 0 ? addr.slice(at + 1) : null, upn: null });
    return addr;
  };
  const add = (kind: "delivered" | "blocked" | "permitted" | "clicked-blocked", ev: Record<string, unknown>, t: Record<string, unknown>, guid: string) => {
    const threatId = s(t.threatID) ?? s(t.threatId), cls = (s(t.classification) ?? "").toLowerCase(), status = s(t.threatStatus);
    const reached = kind === "delivered" || kind === "permitted";
    const sev: Severity | null = !reached ? "info" : HIGH.has(cls) ? "high" : cls === "spam" ? "low" : null;
    const st = (status ?? "").toLowerCase();
    const open = st === "falsepositive" ? false : !reached ? false : st === "cleared" ? null : true;
    const isClick = kind === "permitted" || kind === "clicked-blocked";
    const recipient = who(firstAddr(ev.recipient) ?? firstAddr(ev.toAddresses));
    const what = isClick ? `${kind === "permitted" ? "Click permitted" : "Click blocked"} to ${cls || "threat"} URL` : `${kind === "delivered" ? "Delivered" : "Blocked"} ${cls || "threat"} message`;
    const when = iso(isClick ? ev.clickTime : ev.messageTime);
    obs.push(emptyObs({
      type: "alert", identityRef: recipient, sourceId: `${isClick ? "click" : "msg"}|${isClick ? (s(ev.id) ?? guid) : guid}|${threatId ?? ""}`, sourceRef: s(t.threatUrl) ?? s(t.threatURL) ?? s(ev.threatURL),
      title: cap(`${what}${s(ev.subject) ? `: ${ev.subject}` : ""}`, 300),
      description: cap([
        isClick ? `URL: ${s(ev.url) ?? "?"}${s(ev.clickIP) ? ` from ${ev.clickIP}` : ""}.` : `Subject: ${s(ev.subject) ?? "(none)"}.`,
        `Sender ${s(ev.sender) ?? "?"}${s(ev.senderIP) ? ` (${ev.senderIP})` : ""}.`,
        s(t.threat) ? `Threat: ${t.threat}${s(t.threatType) ? ` (${t.threatType})` : ""}.` : "",
        s(ev.quarantineFolder) ? `Quarantined in ${ev.quarantineFolder}${s(ev.quarantineRule) ? ` by ${ev.quarantineRule}` : ""}.` : "",
        reached ? "" : "Blocked by Proofpoint: nothing reached the user.",
      ].filter(Boolean).join(" "), 4000),
      severityOrig: cls ? `classification ${cls}` : null, severity: sev,
      detectedAt: iso(t.threatTime) ?? when, firstSeen: when, lastSeen: when, observedAt: when,
      statusOrig: [kind, status ? `threat ${status}` : ""].filter(Boolean).join(", "), open,
      confidence: recipient ? "high" : "medium", reviewNeeded: st === "cleared" || !recipient,
      raw: { event: kind, guid, message_id: s(ev.messageID), threat_id: threatId, threat_type: s(t.threatType), classification: cls || null, threat_status: status, campaign_id: s(t.campaignId) ?? s(t.campaignID),
        sender: s(ev.sender), sender_ip: s(ev.senderIP), ...(isClick ? { url: s(ev.url), click_ip: s(ev.clickIP) } : { spam_score: num(ev.spamScore), phish_score: num(ev.phishScore), impostor_score: num(ev.impostorScore), malware_score: num(ev.malwareScore) }) },
    }));
  };
  for (const [key, kind] of [["messagesDelivered", "delivered"], ["messagesBlocked", "blocked"]] as const) for (const ev of r[key]) {
    const guid = s(ev.GUID), threats: Record<string, unknown>[] = Array.isArray(ev.threatsInfoMap) ? ev.threatsInfoMap.filter(isObjectLike) : [];
    if (!guid || !threats.length) { skipped++; continue; }
    for (const t of threats) add(kind, ev, t, guid);
  }
  for (const [key, kind] of [["clicksPermitted", "permitted"], ["clicksBlocked", "clicked-blocked"]] as const) for (const ev of r[key]) {
    const guid = s(ev.GUID) ?? s(ev.id);
    if (!guid) { skipped++; continue; }
    add(kind, ev, ev, guid);
  }
  if (skipped) warn.push(`${skipped} event(s) without a GUID or threat were skipped.`);
  if (obs.length) warn.push("Proofpoint gives no severity: delivered messages and permitted clicks with malware, phish, impostor or TOAD threats read as high and spam as low; blocked ones as informational and closed (RAMP's reading).");
  if (obs.some((o) => o.open === null)) warn.push("Threats Proofpoint marks cleared are kept for review, not closed.");
  return { assets: [], identities: [...ids.values()], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/** The hour-long intervals (Proofpoint's maximum) from `since` to `until`, at most `max` of them, as ISO 8601 interval strings. */
export function tapIntervals(sinceMs: number, untilMs: number, max: number): { interval: string; end: number }[] {
  const out: { interval: string; end: number }[] = [];
  const z = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  // Whole seconds, so the end of one sync is exactly the start of the next.
  sinceMs = Math.floor(sinceMs / 1000) * 1000; untilMs = Math.floor(untilMs / 1000) * 1000;
  for (let a = sinceMs; a + 30_000 <= untilMs && out.length < max; ) { const b = Math.min(a + 3_600_000, untilMs); out.push({ interval: `${z(a)}/${z(b)}`, end: b }); a = b; }
  return out;
}
