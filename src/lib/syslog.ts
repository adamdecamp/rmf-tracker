import "server-only";
import dgram from "node:dgram";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { APP_ROOT, all, get, getSetting, setSetting } from "./db";
import { audit, type User } from "./auth";
import { sendMail } from "./smtp";
import { smtpConfig } from "./reminder-settings";
import type { ChainRow } from "./audit-chain-core";
import { rfc5424, cef, frame, testMessage, hostProblem, TRANSPORTS, FORMATS, FACILITIES, DEFAULT_PORT, type Transport, type Format, type Origin } from "./syslog-core";
export * from "./syslog-core";

const BATCH = 200;
const MAX_BATCHES_PER_RUN = 25;
const TIMEOUT_MS = 10_000;

export function syslogConfig() {
  const t = getSetting("syslog_transport") as Transport;
  const transport: Transport = TRANSPORTS.includes(t) ? t : "tls";
  const f = getSetting("syslog_format") as Format;
  const fac = Number(getSetting("syslog_facility"));
  const port = Number(getSetting("syslog_port"));
  return {
    enabled: getSetting("syslog_enabled") === "1",
    host: getSetting("syslog_host") ?? "",
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT[transport],
    transport,
    format: (FORMATS.includes(f) ? f : "rfc5424") as Format,
    facility: FACILITIES.some((x) => x.id === fac) ? fac : 13,
    ca: getSetting("syslog_ca") ?? "",
    clientCert: process.env.RMF_SYSLOG_CERT ?? "",
  };
}
export type SyslogConfig = ReturnType<typeof syslogConfig>;

export type SyslogState = { ok: boolean; at: string; message: string; failingSince?: string | null; alerted?: boolean; lastSentId?: number };
export function syslogState(): SyslogState | null {
  try { const v = getSetting("syslog_state"); return v ? (JSON.parse(v) as SyslogState) : null; } catch { return null; }
}
const saveState = (s: SyslogState) => setSetting("syslog_state", JSON.stringify(s));

export const syslogCursor = () => Number(getSetting("syslog_cursor") ?? 0) || 0;
export function syslogBacklog() {
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE id > ?", syslogCursor())!.n;
}

let version = "";
const appVersion = () => {
  if (!version) { try { version = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "package.json"), "utf8")).version ?? "0"; } catch { version = "0"; } }
  return version;
};
const origin = (c: SyslogConfig): Origin => ({ hostname: os.hostname(), appName: "rmf-tracker", procId: process.pid, facility: c.facility });

function tlsOptions(c: SyslogConfig): tls.ConnectionOptions {
  const o: tls.ConnectionOptions = { host: c.host.replace(/^\[|\]$/g, ""), port: c.port, servername: net.isIP(c.host.replace(/^\[|\]$/g, "")) ? undefined : c.host, rejectUnauthorized: true, minVersion: "TLSv1.2" };
  if (c.ca.trim()) o.ca = c.ca;
  const e = process.env;
  try {
    if (e.RMF_SYSLOG_CERT && e.RMF_SYSLOG_KEY) { o.cert = fs.readFileSync(e.RMF_SYSLOG_CERT); o.key = fs.readFileSync(e.RMF_SYSLOG_KEY); o.passphrase = e.RMF_SYSLOG_KEY_PASSPHRASE; }
  } catch (err) { throw new Error(`Cannot read the syslog client certificate: ${err instanceof Error ? err.message : err}`); }
  return o;
}

/** Deliver messages over one connection. Resolves once the stream has been flushed and closed cleanly (TCP/TLS) or every datagram sent (UDP). */
function deliver(c: SyslogConfig, msgs: string[]): Promise<void> {
  const host = c.host.replace(/^\[|\]$/g, "");
  if (c.transport === "udp") {
    return new Promise((resolve, reject) => {
      const sock = dgram.createSocket(net.isIPv6(host) ? "udp6" : "udp4");
      const timer = setTimeout(() => { sock.close(); reject(new Error("Timed out sending UDP datagrams.")); }, TIMEOUT_MS);
      let i = 0;
      const next = () => {
        if (i >= msgs.length) { clearTimeout(timer); sock.close(); resolve(); return; }
        sock.send(frame(msgs[i++], "udp"), c.port, host, (err) => { if (err) { clearTimeout(timer); sock.close(); reject(err); } else next(); });
      };
      sock.on("error", (err) => { clearTimeout(timer); sock.close(); reject(err); });
      next();
    });
  }
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err?: Error) => { if (done) return; done = true; clearTimeout(timer); s.destroy(); if (err) reject(err); else resolve(); };
    const payload = Buffer.concat(msgs.map((m) => frame(m, c.transport)));
    const onConnect = () => { s.write(payload, (err) => { if (err) finish(err); else s.end(); }); };
    const s: net.Socket = c.transport === "tls" ? tls.connect(tlsOptions(c), onConnect) : net.connect({ host, port: c.port }, onConnect);
    const timer = setTimeout(() => finish(new Error(`Timed out talking to ${c.host}:${c.port}.`)), TIMEOUT_MS);
    s.on("error", (err) => finish(err));
    s.on("close", () => finish());
  });
}

function format(c: SyslogConfig, r: ChainRow & { system?: string | null }) {
  const max = c.transport === "udp" ? 1200 : 4000;
  return c.format === "cef" ? cef(r, origin(c), appVersion(), max) : rfc5424(r, origin(c), max);
}

const describe = (e: unknown): string => {
  // A host name that resolves to several addresses fails with an AggregateError whose own message is empty.
  if (e instanceof AggregateError && e.errors.length) return [...new Set(e.errors.map(describe))].join("; ");
  const m = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: string })?.code;
  return code && !m.includes(code) ? `${code}: ${m}` : m;
};

async function alertAdmins(c: SyslogConfig, message: string) {
  const smtp = smtpConfig();
  if (!smtp.host || !smtp.from) return false;
  const to = all<{ email: string }>("SELECT email FROM users WHERE is_admin = 1 AND active = 1 AND email IS NOT NULL AND email <> ''").map((u) => u.email);
  if (!to.length) return false;
  const b = getSetting("classification_banner") || "";
  const org = getSetting("org_name") ?? "Organization";
  await sendMail(smtp, {
    to, subject: `${b ? `${b} // ` : ""}RAMP: audit forwarding to ${c.host} is failing`,
    text: `${b ? `${b}\n\n` : ""}The ${org} RAMP cannot send audit records to the syslog server ${c.host}:${c.port} (${c.transport.toUpperCase()}).\n\nError: ${message}\n\nAudit records are still written locally and will be sent, in order, once the server is reachable again. Check Settings & data → Audit forwarding.\n(AU-5: audit logging process failure.)${b ? `\n\n${b}` : ""}`,
  });
  return true;
}

type G = typeof globalThis & { __rmfSyslogBusy?: boolean; __rmfSyslogAgain?: boolean; __rmfSyslogTimer?: NodeJS.Timeout; __rmfSyslogNudge?: NodeJS.Timeout | undefined; __rmfAuditNudge?: () => void };

/** Send every audit entry after the cursor, in order. The cursor moves only after a batch is delivered, so nothing is skipped. */
export async function forwardPending(): Promise<{ sent: number; error?: string }> {
  const g = globalThis as G;
  if (g.__rmfSyslogBusy) { g.__rmfSyslogAgain = true; return { sent: 0 }; }
  const c = syslogConfig();
  if (!c.enabled || hostProblem(c.host)) return { sent: 0 };
  g.__rmfSyslogBusy = true;
  let sent = 0;
  const prev = syslogState();
  try {
    for (let b = 0; b < MAX_BATCHES_PER_RUN; b++) {
      g.__rmfSyslogAgain = false;
      const rows = all<ChainRow & { system: string | null }>(
        "SELECT a.id, a.at, a.user_id, a.username, a.system_id, s.name AS system, a.action, a.entity, a.entity_id, a.details, a.prev_hash, a.hash FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id WHERE a.id > ? ORDER BY a.id LIMIT ?",
        syslogCursor(), BATCH);
      if (!rows.length) break;
      await deliver(c, rows.map((r) => format(c, r)));
      const last = rows[rows.length - 1].id;
      setSetting("syslog_cursor", String(last));
      sent += rows.length;
      if (rows.length < BATCH && !g.__rmfSyslogAgain) break;
    }
    const now = new Date().toISOString();
    if (prev && !prev.ok) {
      saveState({ ok: true, at: now, message: `Delivered ${sent} entr${sent === 1 ? "y" : "ies"}.`, lastSentId: syslogCursor() });
      audit(null, "Audit forwarding restored", { details: { host: c.host, failing_since: prev.failingSince, error: prev.message } });
    } else if (sent || !prev) {
      saveState({ ok: true, at: now, message: `Delivered ${sent} entr${sent === 1 ? "y" : "ies"}.`, lastSentId: syslogCursor() });
    }
    return { sent };
  } catch (e) {
    const message = describe(e);
    const now = new Date().toISOString();
    if (!prev || prev.ok) {
      // First failure of an outage: record it once (it will be forwarded when the link returns) and alert administrators (AU-5).
      saveState({ ok: false, at: now, message, failingSince: now, alerted: false });
      audit(null, "Audit forwarding failed", { details: { host: c.host, port: c.port, transport: c.transport, error: message, backlog: syslogBacklog() } });
      let alerted = false;
      try { alerted = await alertAdmins(c, message); } catch (err) { console.error("[syslog] alert email failed:", describe(err)); }
      saveState({ ok: false, at: now, message, failingSince: now, alerted });
    } else {
      saveState({ ...prev, at: now, message });
    }
    return { sent, error: message };
  } finally {
    g.__rmfSyslogBusy = false;
  }
}

/** Send one test message with the current settings; does not move the cursor. */
export async function sendTest(u: User) {
  const c = syslogConfig();
  const p = hostProblem(c.host);
  if (p) throw new Error(p);
  await deliver(c, [testMessage(origin(c), c.format, appVersion(), u.username)]);
}

function tick() {
  forwardPending().catch((e) => console.error("[syslog]", describe(e)));
}

/** Start the forwarder: a 15-second sweep, plus a short debounce after each new audit entry so records leave within about a second. */
export function ensureSyslogForwarder() {
  const g = globalThis as G;
  if (g.__rmfSyslogTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfSyslogTimer = setInterval(tick, 15_000);
  g.__rmfSyslogTimer.unref?.();
  g.__rmfAuditNudge = () => {
    if (g.__rmfSyslogNudge) return;
    g.__rmfSyslogNudge = setTimeout(() => { g.__rmfSyslogNudge = undefined; if (syslogConfig().enabled) tick(); }, 750);
    g.__rmfSyslogNudge.unref?.();
  };
}
