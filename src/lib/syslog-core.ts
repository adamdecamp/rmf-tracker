// Audit forwarding to a syslog server or SIEM (AU-4(1), AU-6(4), AU-9(2)): message formats and framing. Pure.
import type { ChainRow } from "./audit-chain-core";

export const TRANSPORTS = ["udp", "tcp", "tls"] as const;
export type Transport = (typeof TRANSPORTS)[number];
export const FORMATS = ["rfc5424", "cef"] as const;
export type Format = (typeof FORMATS)[number];
export const DEFAULT_PORT: Record<Transport, number> = { udp: 514, tcp: 514, tls: 6514 };
/** RFC 5424 facilities offered: 13 log audit, 10 security/authorization, 4 auth, 16-23 local0-7. */
export const FACILITIES: { id: number; label: string }[] = [
  { id: 13, label: "13 — log audit" }, { id: 10, label: "10 — security/authorization (authpriv)" }, { id: 4, label: "4 — security/authorization (auth)" },
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: 16 + n, label: `${16 + n} — local${n}` })),
];
/** Private enterprise number used for structured data. 32473 is reserved by IANA for documentation (RFC 5612); SIEMs parse it like any other. */
export const SD_ID = "rmf@32473";
export const UDP_MAX = 8192;

/** Syslog severity for an audit action: failures and lockouts are warnings, security changes notices, the rest informational. */
export function severity(action: string) {
  if (/\b(fail|failed|denied|refused|locked|broken|invalid|error)\b/i.test(action)) return 4;
  if (/\b(user|role|admin|password|certificate|sso|setting|key|trust|crl|backup|restore|deleted?|disabled|authoriz|ato|accept)/i.test(action)) return 5;
  return 6;
}

const isoTime = (at: string) => (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(at) ? `${at.replace(" ", "T")}Z` : at);
const ascii = (s: string, max: number) => (s.replace(/[^\x21-\x7e]/g, "_").slice(0, max) || "-");
const sdEscape = (s: string) => s.replace(/[\\"\]]/g, (c) => `\\${c}`);

export type Origin = { hostname: string; appName: string; procId: string | number; facility: number };

/** RFC 5424 header. */
function header(o: Origin, sev: number, at: string, msgId: string) {
  return `<${o.facility * 8 + sev}>1 ${isoTime(at)} ${ascii(o.hostname, 255)} ${ascii(o.appName, 48)} ${ascii(String(o.procId), 128)} ${ascii(msgId, 32)}`;
}

/** Short, single-line text of the details (JSON as stored), truncated to fit. */
function detailText(details: string | null, max: number) {
  if (!details) return "";
  const t = details.replace(/[\r\n]+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** RFC 5424 message: structured data carries the fields, MSG is "action: details" in UTF-8. */
export function rfc5424(r: ChainRow & { system?: string | null }, o: Origin, maxDetails = 4000) {
  const sd: [string, string | number | null | undefined][] = [
    ["eventId", r.id], ["user", r.username], ["userId", r.user_id], ["systemId", r.system_id], ["system", r.system], ["entity", r.entity], ["entityId", r.entity_id], ["hash", r.hash], ["prevHash", r.prev_hash],
  ];
  const params = sd.filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}="${sdEscape(String(v))}"`).join(" ");
  const d = detailText(r.details, maxDetails);
  return `${header(o, severity(r.action), r.at, "AUDIT")} [${SD_ID} ${params}] \uFEFF${r.action}${d ? `: ${d}` : ""}`;
}

const cefHead = (s: string) => s.replace(/[\\|]/g, (c) => `\\${c}`).replace(/[\r\n]+/g, " ");
const cefExt = (s: string) => s.replace(/[\\=]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n").replace(/\r/g, "\\r");
/** Stable event class id from the action text, so a SIEM can build rules on it. */
export const signatureId = (action: string) => action.toLowerCase().replace(/\b(\d+|[0-9a-f]{8,})\b/g, "").replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "").slice(0, 63) || "event";
/** CEF severity 0-10 from syslog severity. */
const cefSeverity = (sev: number) => (sev <= 4 ? 7 : sev === 5 ? 5 : 3);
const epochMs = (at: string) => { const t = Date.parse(isoTime(at)); return Number.isFinite(t) ? String(t) : ""; };

/** ArcSight Common Event Format, carried as the MSG of an RFC 5424 header. */
export function cef(r: ChainRow & { system?: string | null }, o: Origin, version: string, maxDetails = 4000) {
  const sev = severity(r.action);
  const ext: [string, string | number | null | undefined][] = [
    ["rt", epochMs(r.at)], ["externalId", r.id], ["suser", r.username], ["suid", r.user_id], ["act", r.action],
    ["cs1Label", r.system_id != null ? "System" : null], ["cs1", r.system_id != null ? `${r.system_id}${r.system ? ` ${r.system}` : ""}` : null],
    ["cs2Label", r.entity ? "Object" : null], ["cs2", r.entity ? `${r.entity}${r.entity_id ? ` ${r.entity_id}` : ""}` : null],
    ["cs3Label", r.hash ? "Hash" : null], ["cs3", r.hash], ["cs4Label", r.prev_hash ? "PrevHash" : null], ["cs4", r.prev_hash],
    ["msg", detailText(r.details, maxDetails)], ["dvchost", o.hostname],
  ];
  const e = ext.filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}=${cefExt(String(v))}`).join(" ");
  const body = `CEF:0|RMF Tracker|RMF Tracker|${cefHead(version)}|${cefHead(signatureId(r.action))}|${cefHead(r.action.slice(0, 512))}|${cefSeverity(sev)}|${e}`;
  return `${header(o, sev, r.at, "AUDIT")} - ${body}`;
}

/** A test message in the chosen format. */
export function testMessage(o: Origin, format: Format, version: string, by: string, at = new Date().toISOString().slice(0, 19).replace("T", " ")) {
  const r: ChainRow = { id: 0, at, user_id: null, username: by, system_id: null, action: "Syslog test message", entity: null, entity_id: null, details: JSON.stringify({ note: "Test from RMF Tracker. Not an audit record." }), prev_hash: null, hash: null };
  const m = format === "cef" ? cef(r, o, version).replace("externalId=0 ", "") : rfc5424(r, o).replace('eventId="0" ', "");
  return m.replace(" AUDIT ", " TEST ");
}

/** Octet-counting framing for TCP and TLS (RFC 6587 §3.4.1, RFC 5425). UDP sends the message as one datagram. */
export function frame(msg: string, t: Transport): Buffer {
  const b = Buffer.from(msg, "utf8");
  return t === "udp" ? b : Buffer.concat([Buffer.from(`${b.length} `, "ascii"), b]);
}

export function hostProblem(host: string) {
  if (!host) return "Enter the syslog server's host name or address.";
  if (!/^[A-Za-z0-9.:\-\[\]_]+$/.test(host) || host.length > 253) return "The syslog host is not a valid host name or address.";
  return null;
}
