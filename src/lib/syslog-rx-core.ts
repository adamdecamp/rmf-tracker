// The syslog receiver's pure parts: settings from the environment, sender allow list, TCP framing and which lines
// are kept. The receiver itself (syslog-rx.ts) only spools kept lines to disk; a connector imports them later.
//
// Settings (environment only, so the receiver is the server administrator's decision):
//   RMF_SYSLOG_IN_UDP_PORT, RMF_SYSLOG_IN_TCP_PORT  ports to listen on (either or both; neither means off)
//   RMF_SYSLOG_IN_BIND                           address to bind, default 127.0.0.1 (a local relay forwards to it)
//   RMF_SYSLOG_IN_ALLOW                          senders allowed: IPv4/IPv6 addresses or IPv4 CIDR ranges, comma separated;
//                                             required when binding anything but loopback
//   RMF_SYSLOG_IN_MAX_MB                         most spooled per day, default 200; beyond it lines are counted and dropped
//   RMF_SYSLOG_IN_KEEP_DAYS                      spool files kept, default 14
// Plain syslog has no authentication or encryption. TLS (RFC 5425) is not implemented: on a network, receive with a
// relay that does TLS (rsyslog, syslog-ng) and forward to this receiver on loopback.

export type SyslogConfig = { udp: number | null; tcp: number | null; bind: string; allow: string[]; maxBytes: number; keepDays: number };

const port = (v: string | undefined, name: string) => {
  if (!v?.trim()) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`${name} must be a port number from 1 to 65535.`);
  return n;
};

export const isLoopback = (a: string) => a === "127.0.0.1" || a === "::1" || a === "localhost" || /^127\./.test(a) || a === "::ffff:127.0.0.1";

/** Settings from the environment, or null when the receiver is off. Throws on a setting that can't be used safely. */
export function syslogConfig(env: Record<string, string | undefined>): SyslogConfig | null {
  const udp = port(env.RMF_SYSLOG_IN_UDP_PORT, "RMF_SYSLOG_IN_UDP_PORT"), tcp = port(env.RMF_SYSLOG_IN_TCP_PORT, "RMF_SYSLOG_IN_TCP_PORT");
  if (!udp && !tcp) return null;
  const bind = env.RMF_SYSLOG_IN_BIND?.trim() || "127.0.0.1";
  const allow = (env.RMF_SYSLOG_IN_ALLOW ?? "").split(/[\s,]+/).filter(Boolean);
  for (const a of allow) if (!validAllow(a)) throw new Error(`RMF_SYSLOG_IN_ALLOW: "${a}" is not an IP address or IPv4 CIDR range.`);
  if (!isLoopback(bind) && !allow.length) throw new Error("RMF_SYSLOG_IN_ALLOW must list the senders when the receiver binds an address other than loopback: plain syslog has no authentication.");
  const mb = env.RMF_SYSLOG_IN_MAX_MB?.trim() ? Number(env.RMF_SYSLOG_IN_MAX_MB) : 200, keep = env.RMF_SYSLOG_IN_KEEP_DAYS?.trim() ? Number(env.RMF_SYSLOG_IN_KEEP_DAYS) : 14;
  if (!(mb > 0 && mb <= 100_000)) throw new Error("RMF_SYSLOG_IN_MAX_MB must be between 1 and 100000.");
  if (!(Number.isInteger(keep) && keep >= 1 && keep <= 3650)) throw new Error("RMF_SYSLOG_IN_KEEP_DAYS must be a whole number of days from 1 to 3650.");
  return { udp, tcp, bind, allow, maxBytes: Math.round(mb * 1024 * 1024), keepDays: keep };
}

const v4 = (s: string) => { const p = s.split("."); if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null; return p.reduce((n, x) => n * 256 + Number(x), 0); };
function validAllow(a: string) {
  const [ip = "", bits] = a.split("/");
  if (bits !== undefined) return v4(ip) !== null && /^\d{1,2}$/.test(bits) && Number(bits) <= 32;
  return v4(a) !== null || /^[0-9a-f:]+$/i.test(a) && a.includes(":");
}

/** Whether a sender may send. An empty list allows any sender (only possible on loopback). IPv4-mapped IPv6 is unwrapped. */
export function senderAllowed(addr: string, allow: string[]) {
  if (!allow.length) return true;
  const a = addr.replace(/^::ffff:/i, "").toLowerCase(), n = v4(a);
  return allow.some((rule) => {
    const [ip = "", bits] = rule.toLowerCase().split("/");
    if (bits === undefined) return ip === a;
    const base = v4(ip); if (n === null || base === null) return false;
    const b = Number(bits), mask = b === 0 ? 0 : (0xffffffff << (32 - b)) >>> 0;
    return ((n & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

export const MAX_LINE = 16 * 1024;

/**
 * Split a TCP stream into messages: octet-counted ("<length> <message>", RFC 6587 section 3.4.1, the length in bytes)
 * or ending in a line feed (non-transparent framing). Works on bytes, so a multi-byte UTF-8 character never shifts a
 * frame; each message is decoded after it is cut. Returns the messages and the unread rest. `overflow` means the rest
 * has grown past the largest message allowed with no frame end, and the connection should be closed.
 */
export function tcpFrames(input: Buffer | string): { messages: string[]; rest: Buffer; overflow: boolean } {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  const messages: string[] = [];
  let i = 0;
  while (i < buf.length) {
    const m = /^(\d{1,6}) /.exec(buf.subarray(i, i + 8).toString("latin1"));
    if (m) {
      const len = Number(m[1]), start = i + m[0].length;
      if (len > MAX_LINE) return { messages, rest: Buffer.alloc(0), overflow: true };
      if (buf.length - start < len) break;
      messages.push(buf.subarray(start, start + len).toString("utf8")); i = start + len; continue;
    }
    const nl = buf.indexOf(0x0a, i);
    if (nl < 0) break;
    messages.push(buf.subarray(i, nl).toString("utf8").replace(/\r$/, "")); i = nl + 1;
  }
  const rest = Buffer.from(buf.subarray(i));
  // An octet-counted message still arriving carries its "<length> " prefix as well as up to MAX_LINE bytes.
  const prefix = /^(\d{1,6}) /.exec(rest.subarray(0, 8).toString("latin1"))?.[0].length ?? 0;
  return { messages, rest, overflow: rest.length > MAX_LINE + prefix };
}

/** Kept: CEF or LEEF events, one per line, control characters removed. Everything else is counted and dropped. */
export function keepLine(msg: string): string | null {
  const s = msg.replace(/[\r\n]+/g, " ").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trim();
  if (!s || s.length > MAX_LINE || !/CEF:\d|LEEF:\d/.test(s)) return null;
  return s;
}

export const spoolName = (d: Date) => `${d.toISOString().slice(0, 10)}.log`;

/** Spool files older than the keep period, by name. */
export function expiredSpools(names: string[], now: Date, keepDays: number) {
  const cut = new Date(now.getTime() - keepDays * 86400000).toISOString().slice(0, 10);
  return names.filter((n) => /^\d{4}-\d{2}-\d{2}\.log$/.test(n) && n.slice(0, 10) < cut);
}

/** The spool position a connector has read to: a file name and a byte offset in it. */
export type SpoolCursor = { file: string; offset: number };
export function parseCursor(v: string | null | undefined): SpoolCursor | null {
  try { const j = JSON.parse(v ?? "") as SpoolCursor; return typeof j?.file === "string" && /^\d{4}-\d{2}-\d{2}\.log$/.test(j.file) && Number.isInteger(j.offset) && j.offset >= 0 ? j : null; } catch { return null; }
}
